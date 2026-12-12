// One and only place that stores runtime config for the whole package.
import { readVisCoreBuildInfoFromEnv } from "./buildInfo";

let mapApiToken = '';

type Mode = 'production' | 'development' | '';

// Helper to safely get environment variables
// In Jest: uses global importMeta injected by jest.config.js  
// In Vite/runtime: uses import.meta.env (transformed by Babel)
declare const importMeta: any;
const env = typeof importMeta !== 'undefined'
  ? importMeta.env
  : (import.meta as any)?.env ?? {};

let runtimeEnv: {
  prodOrDev: Mode;
  apiBaseDomain: string;
  apiBaseDomainDev: string;
  appName: string;
} = {
  prodOrDev: env.VITE_PROD_OR_DEV ?? '',
  apiBaseDomain: env.VITE_API_BASE_DOMAIN ?? '',
  apiBaseDomainDev: env.VITE_API_BASE_DOMAIN_DEV ?? '',
  appName: env.VITE_APP_NAME ?? '',
};

const visCoreBuildInfo = readVisCoreBuildInfoFromEnv(env);

if (typeof window !== 'undefined') {
  (window as any).__TFN_VIS_CORE_BUILD_INFO__ = visCoreBuildInfo;
}

// ---- setters / getters ----
export const setAppName = (v: string) => { runtimeEnv.appName = v || ''; };
export const getAppName = () => runtimeEnv.appName;

export const setMapApiToken = (v?: string) => { mapApiToken = v ?? ''; };
export const getMapApiToken = () => mapApiToken;

export const setProdOrDev = (v?: string) => {
  const s = (v ?? '').toLowerCase();
  runtimeEnv.prodOrDev = s.startsWith('prod') ? 'production' : s.startsWith('dev') ? 'development' : '';
};
export const getProdOrDev = (): Mode => runtimeEnv.prodOrDev;

export const setApiBaseDomain = (v?: string) => {
  runtimeEnv.apiBaseDomain = (v ?? '').replace(/\/+$/, '');
};
export const getApiBaseDomain = () => runtimeEnv.apiBaseDomain;

export const setApiBaseDomainDev = (v?: string) => {
  runtimeEnv.apiBaseDomainDev = (v ?? '').replace(/\/+$/, '');
};
export const getApiBaseDomainDev = () => runtimeEnv.apiBaseDomainDev;

// Optional tiny debug helper (remove later if you like)
export const __runtimeSnapshot = () => ({ ...runtimeEnv, mapApiToken });
export const getVisCoreRuntimeBuildInfo = () => ({ ...visCoreBuildInfo });
