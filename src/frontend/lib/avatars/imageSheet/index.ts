// Image → sprite sheet: the pure half (rules, landmarks, frame plan, poses). The canvas renderer lives in frontend/components/tools.
export { checkSourceImage, SOURCE_LIMITS, SOURCE_RULES, type SourceCheck, type SourceIssue } from "./rules";
export { findLandmarks, type Landmarks, type Pt } from "./landmarks";
export { SHEET_PLAN, type FrameSpec, type Mark, type PlanRow } from "./plan";
export { frameScene, RENDER, type Overlay, type Scene } from "./scene";
