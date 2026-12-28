import type { OfficialKind } from "./competitive";

export type DiscordRatingChange = {
    id: string;
    action: "import" | "add" | "correct" | "void";
    occurredAt: string;
    playedOn: string | null;
    kind: OfficialKind | "legacy" | null;
    direct: boolean;
    before: number;
    after: number;
};

export type DiscordRankedPlayer =
    | { ok: false; message: string }
    | { ok: true; hidden: true; slug: string; username: string; seasonName: string }
    | {
          ok: true;
          hidden: false;
          slug: string;
          username: string;
          seasonName: string;
          rating: number;
          lifetimeGames: number;
          status: {
              placements: number;
              games: number;
              ranked: boolean;
              qualified: boolean;
              inactive: boolean;
              lastRankedAt: string | null;
          };
          changes: DiscordRatingChange[];
          nextBefore: string | null;
      };
