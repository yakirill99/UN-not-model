/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The git build version baked at image build time (see frontend/Dockerfile). */
  readonly VITE_APP_VERSION?: string
}
