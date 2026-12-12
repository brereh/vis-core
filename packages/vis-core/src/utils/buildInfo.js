import {
  VIS_CORE_BUILD_INFO_HEADER,
  VIS_CORE_REPOSITORY_URL,
} from "../buildInfo";
import { getVisCoreRuntimeBuildInfo } from "../runtime";

export const getVisCoreBuildInfo = () => {
  return getVisCoreRuntimeBuildInfo();
};

export const formatVisCoreBuildInfoForFooter = () => {
  const { version } = getVisCoreBuildInfo();
  return `Built with TfN vis-core ${version}`;
};

export const appendVisCoreBuildInfoToTechnicalDetails = (technicalDetails) => {
  const { version, commitHash } = getVisCoreBuildInfo();
  const existingDetails = String(technicalDetails ?? "").trim();
  const buildDetails = [
    VIS_CORE_BUILD_INFO_HEADER,
    `version: ${version}`,
    `commit hash: ${commitHash}`,
  ].join("\n");

  if (!existingDetails) {
    return buildDetails;
  }

  return `${existingDetails}\n\n${buildDetails}`;
};

export const getVisCoreSourceUrl = () => {
  return VIS_CORE_REPOSITORY_URL;
};
