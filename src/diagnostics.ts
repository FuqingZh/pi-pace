import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

export type Diagnostic = {
  message: string;
  location?: string;
  note?: string;
  help?: string;
};

export function formatDiagnostic({ message, location, note, help }: Diagnostic): string {
  const lines = [message];
  if (location) {
    // Paths and model IDs can contain terminal controls or injected line breaks.
    const safe = location.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, char =>
      "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
    lines.push("  --> " + safe);
    if (note || help) lines.push("   |");
  }
  if (note) lines.push("   = note: " + note);
  if (help) lines.push("   = help: " + help);
  return lines.join("\n");
}

export function diagnose(ctx: ExtensionContext, severity: "error" | "warning", diagnostic: Diagnostic) {
  if (ctx.hasUI) ctx.ui.notify(formatDiagnostic(diagnostic), severity);
}
