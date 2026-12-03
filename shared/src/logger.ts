export type LogLevel = "info" | "warn" | "error";

const REDACTED = "[redacted]";
const secrets = new WeakMap<object, string | number | boolean>();

class SensitiveValue {
  constructor(value: string | number | boolean) {
    secrets.set(this, value);
  }
  toString(): string {
    return REDACTED;
  }
  toJSON(): string {
    return REDACTED;
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return REDACTED;
  }
}

/** A value that must never be printed. Only the logger can tell it apart. */
export type Sensitive = SensitiveValue;

export function sensitive(value: string | number | boolean): Sensitive {
  return new SensitiveValue(value);
}

type Primitive = string | number | boolean | null;
export type LogValue = Primitive | Sensitive;
export type LogContext = Readonly<Record<string, LogValue>>;

export type LogRecord = {
  level: LogLevel;
  event: string;
  context: Record<string, Primitive>;
  at: string;
};

export type LogSink = (record: LogRecord) => void;
export type Logger = (
  level: LogLevel,
  event: string,
  context?: LogContext,
) => void;

type StderrHost = { process?: { stderr?: { write?: (s: string) => unknown } } };

const stderrSink: LogSink = (record) => {
  const host: StderrHost = globalThis;
  host.process?.stderr?.write?.(`${JSON.stringify(record)}\n`);
};

export function createLogger(
  options: { sink?: LogSink; now?: () => Date } = {},
): Logger {
  const sink = options.sink ?? stderrSink;
  const now = options.now ?? (() => new Date());
  return (level, event, context = {}) => {
    try {
      const safe: Record<string, Primitive> = {};
      for (const [key, value] of Object.entries(context)) {
        safe[key] = value instanceof SensitiveValue ? REDACTED : value;
      }
      sink({ level, event, context: safe, at: now().toISOString() });
    } catch {
      // Logging must never crash the caller.
    }
  };
}

export const log: Logger = createLogger();
