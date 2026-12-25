import type { Tutorial } from "@/lib/tutorials/types";
import cad3dView from "./cad-3d-view";
import cadCommentStates from "./cad-comment-states";
import cadComments from "./cad-comments";
import cadHideSectionMeasure from "./cad-hide-section-measure";
import cadMoveParts from "./cad-move-parts";
import cadPage from "./cad-page";
import cadVersions from "./cad-versions";
import cadWork from "./cad-work";
import designCheck from "./design-check";
import designReviews from "./design-reviews";
import partDrawings from "./part-drawings";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [
  cadWork,
  cadPage,
  cad3dView,
  cadHideSectionMeasure,
  cadMoveParts,
  cadComments,
  cadCommentStates,
  designReviews,
  cadVersions,
  designCheck,
  partDrawings,
];
