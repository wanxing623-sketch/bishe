/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STATIC_P2P?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
