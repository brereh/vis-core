export const UNKNOWN_BUILD_VALUE = "unknown";
export const VIS_CORE_BUILD_INFO_HEADER = "vis-core build information";
export const VIS_CORE_REPOSITORY_URL = "https://github.com/Transport-for-the-North/vis-core";

export const VIS_CORE_BUILD_ENV_KEYS = {
  version: "VITE_VIS_CORE_VERSION",
  commitHash: "VITE_VIS_CORE_COMMIT_HASH",
};

export const readBuildValue = (value) => {
  const normalised = String(value ?? "").trim();
  return normalised || UNKNOWN_BUILD_VALUE;
};

export const readVisCoreBuildInfoFromEnv = (env = {}) => {
  return {
    version: readBuildValue(env[VIS_CORE_BUILD_ENV_KEYS.version]),
    commitHash: readBuildValue(env[VIS_CORE_BUILD_ENV_KEYS.commitHash]),
  };
};
