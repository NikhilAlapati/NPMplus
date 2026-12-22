import crypto from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { global as logger } from "../logger.js";

const keyFile = "/data/npmplus/secret.key";
const prefix = "enc:v1:";
const keyLength = 32; // aes-256
const hexKeyPattern = /^[0-9a-f]{64}$/iu;

let keyPromise = null;

/**
 * Reads the encryption key from the key file, or generates and stores a new one.
 * The same promise is reused so parallel calls share a single file access.
 *
 * @returns {Promise<Buffer>}
 */
const getKey = () => {
	keyPromise ??= (async () => {
		try {
			const existing = (await readFile(keyFile, "utf8")).trim();
			if (hexKeyPattern.test(existing)) return Buffer.from(existing, "hex");
			logger.warn("Invalid secret key file, generating a new one. Previously encrypted values will be lost.");
		} catch (err) {
			if (err.code !== "ENOENT") logger.warn(`Could not read secret key file: ${err.message}`);
		}

		const key = crypto.randomBytes(keyLength);
		await mkdir(path.dirname(keyFile), { recursive: true });
		await writeFile(keyFile, `${key.toString("hex")}\n`, { mode: 0o600 });
		return key;
	})();
	return keyPromise;
};

/**
 * Encrypts a plaintext value with AES-256-GCM, returning a string safe to store in the database.
 *
 * @param {string} plaintext
 * @returns {Promise<string>}
 */
const encrypt = async (plaintext) => {
	if (!plaintext) return "";
	const key = await getKey();
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
	const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
	return prefix + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
};

/**
 * Decrypts a value previously returned by encrypt. Plaintext values are returned as they are,
 * so values stored before encryption existed keep working.
 *
 * @param {string} stored
 * @returns {Promise<string|null>} null if the value could not be decrypted
 */
const decrypt = async (stored) => {
	if (!stored) return "";
	if (!stored.startsWith(prefix)) return stored;

	try {
		const key = await getKey();
		const data = Buffer.from(stored.slice(prefix.length), "base64");
		const decipher = crypto.createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
		decipher.setAuthTag(data.subarray(12, 28));
		return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
	} catch (err) {
		logger.error(`Could not decrypt secret: ${err.message}`);
		return null;
	}
};

export default { decrypt, encrypt };
