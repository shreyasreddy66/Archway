import { deriveTagKeys, type RulesConfig, type RulesSource } from "@aws-diagrammer/shared";
import { useEffect, useState } from "react";

import { ApiError, type ApiClient } from "../../api/client.js";

export type TagKeys = ReturnType<typeof deriveTagKeys>;

export type RulesState =
  | Readonly<{ status: "loading" }>
  | Readonly<{
      status: "ready";
      rules: RulesConfig;
      tagKeys: TagKeys;
      delimiter: string;
      source: RulesSource;
      fileName: string;
    }>
  | Readonly<{ status: "invalid"; source: RulesSource; fileName: string; error: string }>
  | Readonly<{ status: "error"; message: string }>;

/**
 * Loads the active rules file: the account's choice once an account is
 * confirmed, else the default (decisions D1, E1). A new `version` re-reads it
 * (the Reload action, decision E2) without touching the cached scan.
 */
export const useRules = (client: ApiClient | undefined, accountId?: string, version = 0): RulesState => {
  const [state, setState] = useState<RulesState>({ status: "loading" });
  useEffect(() => {
    if (client === undefined) {
      return undefined;
    }
    let active = true;
    client.getRules(accountId).then(
      (response) => {
        if (!active) {
          return;
        }
        setState(
          response.status === "ok"
            ? {
                status: "ready",
                rules: response.rules,
                tagKeys: deriveTagKeys(response.rules),
                delimiter: response.rules.system.connectsToDelimiter,
                source: response.source,
                fileName: response.fileName,
              }
            : response,
        );
      },
      (error: unknown) => {
        if (active) {
          setState({
            status: "error",
            message: error instanceof ApiError ? error.message : "Unable to load the rules file",
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [client, accountId, version]);
  return state;
};

/** The rules when they are usable; sub-system features are hidden otherwise. */
export const readyRules = (state: RulesState): Extract<RulesState, { status: "ready" }> | undefined =>
  state.status === "ready" ? state : undefined;
