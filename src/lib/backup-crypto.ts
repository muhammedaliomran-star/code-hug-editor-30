const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

const fromBase64 = (value: string) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

async function compress(bytes: Uint8Array, onProgress?: (value: number) => void) {
  if (typeof CompressionStream === "undefined") {
    onProgress?.(55);
    return bytes;
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const result = new Uint8Array(await new Response(stream).arrayBuffer());
  onProgress?.(55);
  return result;
}

async function decompress(bytes: Uint8Array) {
  if (typeof DecompressionStream === "undefined") return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deriveKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 210_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export type BackupEnvelope = {
  app: "segilly-backup";
  version: 1;
  encrypted: boolean;
  compressed: boolean;
  algorithm: "AES-GCM" | "none";
  salt?: string;
  iv?: string;
  data: string;
};

export async function encodeBackupFile(
  payload: unknown,
  password: string,
  onProgress?: (value: number) => void,
): Promise<{ content: string; encrypted: boolean; compressed: boolean; size: number }> {
  onProgress?.(10);
  const raw = textEncoder.encode(JSON.stringify(payload));
  const compressed = await compress(raw, onProgress);
  let data = compressed;
  let salt: Uint8Array | undefined;
  let iv: Uint8Array | undefined;
  if (password.trim()) {
    salt = crypto.getRandomValues(new Uint8Array(16));
    iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, compressed));
    onProgress?.(80);
  }
  const envelope: BackupEnvelope = {
    app: "segilly-backup",
    version: 1,
    encrypted: Boolean(password.trim()),
    compressed: typeof CompressionStream !== "undefined",
    algorithm: password.trim() ? "AES-GCM" : "none",
    salt: salt ? toBase64(salt) : undefined,
    iv: iv ? toBase64(iv) : undefined,
    data: toBase64(data),
  };
  const content = JSON.stringify(envelope);
  onProgress?.(100);
  return { content, encrypted: envelope.encrypted, compressed: envelope.compressed, size: new Blob([content]).size };
}

export async function decodeBackupFile(content: string, password: string): Promise<unknown> {
  const envelope = JSON.parse(content) as BackupEnvelope;
  if (envelope.app !== "segilly-backup" || envelope.version !== 1) {
    // Backward compatibility with old plain JSON backups.
    return envelope as unknown;
  }
  let data = fromBase64(envelope.data);
  if (envelope.encrypted) {
    if (!password.trim() || !envelope.salt || !envelope.iv) throw new Error("أدخل كلمة مرور النسخة المشفرة");
    const key = await deriveKey(password, fromBase64(envelope.salt));
    try {
      data = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(envelope.iv) }, key, data));
    } catch {
      throw new Error("كلمة مرور النسخة الاحتياطية غير صحيحة");
    }
  }
  if (envelope.compressed) data = await decompress(data);
  return JSON.parse(textDecoder.decode(data));
}
