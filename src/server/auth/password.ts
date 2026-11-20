import { hash, verify } from "@node-rs/argon2";

// @node-rs/argon2 defaults to argon2id; the demo seed hashes with the same library.
export function hashPassword(plain: string): Promise<string> {
  return hash(plain);
}

export async function verifyPassword(hash_: string, plain: string): Promise<boolean> {
  try {
    return await verify(hash_, plain);
  } catch {
    return false; // malformed hash
  }
}
