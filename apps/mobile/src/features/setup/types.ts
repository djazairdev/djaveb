export type SetupColors = Readonly<{
  canvas: string;
  surface: string;
  border: string;
  text: string;
  secondary: string;
}>;

export type NativeCheckState = 'checking' | 'ready' | 'error' | 'timeout';
