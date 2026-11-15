import React from "react";
import { Composition } from "remotion";
import { RankingTop10 } from "./Ranking";
import timeline from "./timeline.json";

// 縦型 1080×1920、30fps。長さはナレーションから決めた timeline.json の合計
export const RemotionRoot: React.FC = () => (
  <Composition
    id="RankingTop10"
    component={RankingTop10}
    durationInFrames={Math.round(timeline.total * timeline.fps)}
    fps={timeline.fps}
    width={1080}
    height={1920}
  />
);
