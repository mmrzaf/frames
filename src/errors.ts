/**
 * The one error type Frame reports. `code` is stable and machine-readable; `hint` names the next
 * step for a person or agent. Exit code 2 means the command line itself was wrong.
 */
export class FrameError extends Error {
  readonly code: string;
  readonly exitCode: 1 | 2;
  readonly hint: string | undefined;
  constructor(code: string, message: string, options: { exitCode?: 1 | 2; hint?: string } = {}) {
    super(message);
    this.name = 'FrameError';
    this.code = code;
    this.exitCode = options.exitCode ?? 1;
    this.hint = options.hint;
  }
}

export function usage(message: string, hint?: string): never {
  throw new FrameError('USAGE', message, { exitCode: 2, hint });
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `promise`, or a rejection with `error()` if it has not settled within `ms`. */
export async function withDeadline<T>(promise: Promise<T>, ms: number, error: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(error()), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
