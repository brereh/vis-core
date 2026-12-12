import { defineConfig } from "vite";
import react from '@vitejs/plugin-react';
import dts from "vite-plugin-dts";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  UNKNOWN_BUILD_VALUE,
  VIS_CORE_BUILD_ENV_KEYS,
  readBuildValue,
} from "./src/buildInfo.js";

const readVisCoreVersion = () => {
  const explicitVersion = readBuildValue(process.env[VIS_CORE_BUILD_ENV_KEYS.version]);
  if (explicitVersion !== UNKNOWN_BUILD_VALUE) {
    return explicitVersion;
  }

  const npmVersion = readBuildValue(process.env.npm_package_version);
  if (npmVersion !== UNKNOWN_BUILD_VALUE) {
    return npmVersion;
  }

  try {
    const packageJsonPath = path.resolve(__dirname, "package.json");
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    return readBuildValue(packageJson?.version);
  } catch (error) {
    console.warn("[vis-core] Failed to resolve package version for build metadata.", error);
    return UNKNOWN_BUILD_VALUE;
  }
};

const readVisCoreCommitHash = () => {
  const explicitCommitHash = readBuildValue(process.env[VIS_CORE_BUILD_ENV_KEYS.commitHash]);
  if (explicitCommitHash !== UNKNOWN_BUILD_VALUE) {
    return explicitCommitHash.slice(0, 12);
  }

  const githubSha = readBuildValue(process.env.GITHUB_SHA);
  if (githubSha !== UNKNOWN_BUILD_VALUE) {
    return githubSha.slice(0, 12);
  }

  try {
    const commitHash = execSync("git rev-parse --short=12 HEAD", {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return readBuildValue(commitHash);
  } catch (error) {
    console.warn("[vis-core] Failed to resolve git commit hash for build metadata.", error);
    return UNKNOWN_BUILD_VALUE;
  }
};

const visCoreBuildInfo = {
  version: readVisCoreVersion(),
  commitHash: readVisCoreCommitHash(),
};

// @ts-ignore - using vite for build only, not for testing
export default defineConfig(({ command }) => ({
  // Explicitly disable test mode to prevent vitest from running
  ...(command === 'serve' || command === 'build' ? {} : { test: undefined }),
  define: {
    [`import.meta.env.${VIS_CORE_BUILD_ENV_KEYS.version}`]: JSON.stringify(visCoreBuildInfo.version),
    [`import.meta.env.${VIS_CORE_BUILD_ENV_KEYS.commitHash}`]: JSON.stringify(visCoreBuildInfo.commitHash),
  },
  plugins: [
    react(),
    dts({
      entryRoot: 'src',
      include: ['src/index.ts', 'src/**/index.*'],
      tsconfigPath: path.resolve(__dirname, 'tsconfig.json'),
      insertTypesEntry: true,
    }),
  ],
  build: {
    cssCodeSplit: false,  
    lib: {
      entry: {
        index:     path.resolve(__dirname, 'src/index.tsx'),
        Components:path.resolve(__dirname, 'src/Components/index.js'),
        contexts:  path.resolve(__dirname, 'src/contexts/index.js'),
        hocs:      path.resolve(__dirname, 'src/hocs/index.js'),
        hooks:     path.resolve(__dirname, 'src/hooks/index.js'),
        layouts:   path.resolve(__dirname, 'src/layouts/index.js'),
        reducers:  path.resolve(__dirname, 'src/reducers/index.js'),
        services:  path.resolve(__dirname, 'src/services/index.js'),
        utils:     path.resolve(__dirname, 'src/utils/index.js'),
        enums:     path.resolve(__dirname, 'src/enums/index.js'),
      },
      name: "VisFrameworkCore",
      formats: ["es", "cjs"],
      fileName: (format, entryName) =>
        `${entryName}.${format === 'es' ? 'js' : 'cjs'}`,
      cssFileName: "style",
    },
    rollupOptions: {
      external: ["react", "react-dom", "react/jsx-runtime", "react-router-dom", "@mapbox/mapbox-gl-draw",
        "mapbox-gl", "maplibre-gl", "@turf/turf", "chroma-js", "polished", "js-cookie", "@auth0/auth0-react", "lodash.debounce",
        "@heroicons/react", "leaflet", "lz-string", "jwt-decode", "html-react-parser", "dompurify", "colorbrewer",
        "@ookla/mapbox-gl-draw-rectangle", "@mapcomponents/react-maplibre", "styled-components", "recharts", "react-select", "proj4"
      ],
      output: {
        globals: { react: "React", "react-dom": "ReactDOM" },
        // assetFileNames: (asset) =>
        //   asset.name?.endsWith('.css') ? '[name][extname]' : 'assets/[name][extname]'
      }
    },
    sourcemap: true
  },
  resolve: {
    alias: {
      Components: path.resolve(__dirname, "src/Components"),
      contexts:   path.resolve(__dirname, "src/contexts"),
      hooks:      path.resolve(__dirname, "src/hooks"),
      services:   path.resolve(__dirname, "src/services"),
      hocs:       path.resolve(__dirname, "src/hocs"),
      layouts:    path.resolve(__dirname, "src/layouts"),
      reducers:   path.resolve(__dirname, "src/reducers"),
      utils:      path.resolve(__dirname, "src/utils"),
      defaults: path.resolve(__dirname, "src/defaults.js"),
      enums: path.resolve(__dirname, "src/enums"),
    },
  },
}));
