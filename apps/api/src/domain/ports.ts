export interface IHealthChecker {
  isDatabaseReady(): Promise<boolean>;
}
