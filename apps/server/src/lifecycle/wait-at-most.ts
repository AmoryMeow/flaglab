// PostgreSQL and Redis close one after the other, and closing the application must finish in
// under a second while both are down.
export const CLIENT_CLOSE_MS = 400;

// The timer is unref'd, so it never keeps a stopping process alive on its own.
export async function waitAtMost(promise: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms).unref();
  });
  try {
    await Promise.race([promise, elapsed]);
  } finally {
    clearTimeout(timer);
  }
}
