import { AgentTimeoutError, type AgentName } from "./types";

export function withAgentTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  agent: AgentName,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new AgentTimeoutError(agent)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  }) as Promise<T>;
}
