import { after } from "next/server";

export function runQuietly(task: () => Promise<void> | void): void {
  const guarded = () => {
    void Promise.resolve()
      .then(task)
      .catch(() => undefined);
  };
  try {
    after(guarded);
  } catch {
    guarded();
  }
}
