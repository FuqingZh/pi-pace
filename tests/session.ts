import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { disposeRuntime, entry, sandbox } from "./sandbox.ts";

type Options = {
  enabled?: boolean;
  config?: string;
  baseline?: boolean;
  oauth?: boolean;
  warm?: boolean;
  extensionPath?: string;
};

// Pi reads process.env. Never overlap fixtures in the same process.
let sessionOpen = false;
export async function openSession({ enabled = true, config, baseline, oauth, warm, extensionPath = entry }: Options = {}) {
  if (sessionOpen) throw new Error("openSession requires an isolated process or a closed previous session");
  const box = sandbox();
  sessionOpen = true;
  const { cwd, agentDir } = box;
  const original = { ...process.env };
  function setEnv(env: NodeJS.ProcessEnv) {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, env);
  }
  setEnv(box.env);
  const cleanup = () => {
    setEnv(original);
    sessionOpen = false;
    box.cleanup();
  };
  try {
    const { writeFileSync } = await import("node:fs");
    const paths: string[] = [];
    if (baseline) {
      const control = cwd + "/control.ts";
      writeFileSync(control, 'export default function control(pi: any) { pi.on("message_update", () => {}); }');
      paths.push(control);
    }
    if (enabled) paths.push(extensionPath);
    if (warm && paths.length) {
      // Compile in a separate process so its compiler heap is not charged to warm startup.
      const { execFileSync } = await import("node:child_process");
      execFileSync(process.execPath, ["--input-type=module", "-e", `
        import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";
        const loader = new DefaultResourceLoader({
          cwd: process.env.HOME, agentDir: process.env.PI_CODING_AGENT_DIR,
          noExtensions: true, additionalExtensionPaths: process.argv.slice(1),
          disabledBuiltinExtensions: ["mcp"], noSkills: true, noPromptTemplates: true,
          noThemes: true, noContextFiles: true,
        });
        await loader.reload();
        if (loader.getExtensions().errors.length) throw Error("Cache warmup failed");
      `, ...paths], { env: box.env, timeout: 30000 });
    }
    if (config !== undefined) {
      writeFileSync(agentDir + "/extensions/pace.json", config);
    }
    const { DefaultResourceLoader, ModelRuntime, SessionManager, createAgentSession } =
      await import("@earendil-works/pi-coding-agent");
    const authPath = agentDir + "/test-auth.json";
    if (oauth) {
      const stub = { type: "oauth", access: "offline", refresh: "unused", expires: Date.now() + 3600000 };
      writeFileSync(authPath, JSON.stringify({ openai: stub, anthropic: stub }), { mode: 0o600 });
    }
    const runtime = await ModelRuntime.create({ allowModelNetwork: false, authPath });
    if (!oauth) await runtime.setRuntimeApiKey("openai", "sk-offline-test-only");
    const model = runtime.getModel("openai", "gpt-6.3-astra") ?? runtime.getModel("openai", "gpt-6-sol");
    if (!model) throw new Error("Missing test model");
    const loaderOptions = {
      cwd, agentDir, noExtensions: true, additionalExtensionPaths: paths,
      disabledBuiltinExtensions: ["mcp"], noSkills: true, noPromptTemplates: true,
      noThemes: true, noContextFiles: true,
    };
    const loader = new DefaultResourceLoader(loaderOptions);
    await loader.reload();
    const { session } = await createAgentSession({
      cwd, agentDir, modelRuntime: runtime, model, noTools: "all",
      resourceLoader: loader, sessionManager: SessionManager.inMemory(cwd),
    });
    const ui = {
      writes: 0, clears: 0, status: "", notice: "", level: "",
      setStatus(key: string, label?: string) {
        if (key !== "pi-pace") return;
        if (label) ui.writes++;
        else ui.clears++;
        ui.status = label ?? "";
      },
      notify(message: string, type = "info") { ui.notice = message; ui.level = type; },
    };
    const errors: string[] = [];
    await session.bindExtensions({ mode: "rpc", uiContext: ui as unknown as ExtensionUIContext,
      onError: e => { errors.push(e.error); } });
    return {
      session, ui, errors, runtime, initialModel: model,
      async close() {
        try {
          session.dispose();
          await disposeRuntime(runtime);
        } finally {
          cleanup();
        }
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
