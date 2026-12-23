import { execFileSync } from "node:child_process";

/**
 * API keys never live in the studio folder or the repo.
 * Order of lookup:
 *  1. Environment (the plugin's userConfig fills these: Claude Code keeps them in its credential store).
 *  2. macOS Keychain, service "sticker-studio", account "openai", "fal" or "figma".
 */
export type SecretName = "openai" | "fal" | "figma";

const ENV: Record<SecretName, string[]> = {
  openai: ["STICKER_OPENAI_API_KEY", "OPENAI_API_KEY"],
  fal: ["STICKER_FAL_KEY", "FAL_KEY"],
  figma: ["STICKER_FIGMA_TOKEN", "FIGMA_TOKEN"],
};

function fromEnv(name: SecretName): string | undefined {
  for (const k of ENV[name]) {
    const v = process.env[k];
    // userConfig leaves the literal placeholder when nothing was entered.
    if (v && v.trim() && !v.includes("${")) return v.trim();
  }
  return undefined;
}

function fromKeychain(name: SecretName): string | undefined {
  if (process.platform !== "darwin") return undefined;
  try {
    const v = execFileSync("security", ["find-generic-password", "-s", "sticker-studio", "-a", name, "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
    return v || undefined;
  } catch {
    return undefined;
  }
}

export function getSecret(name: SecretName): string | undefined {
  return fromEnv(name) ?? fromKeychain(name);
}

export function secretSource(name: SecretName): "plugin settings" | "keychain" | "missing" {
  if (fromEnv(name)) return "plugin settings";
  if (fromKeychain(name)) return "keychain";
  return "missing";
}

export function requireSecret(name: SecretName): string {
  const v = getSecret(name);
  if (!v) {
    const label = { openai: "OpenAI API key", fal: "fal API key", figma: "Figma personal access token" }[name];
    throw new Error(
      `No ${label} found. Add it in the sticker-studio plugin's settings, or to the macOS Keychain (the setup skill explains both). Never paste it into the chat.`,
    );
  }
  return v;
}
