export interface PlatformAdapter {
  openExternal(url: string): Promise<void>;
  notify(message: string): Promise<void>;
}
