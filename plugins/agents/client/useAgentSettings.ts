import { useState } from "react";
import { errToString } from "@shared/utils/error";
import useRequest from "~/hooks/useRequest";
import { client } from "~/utils/ApiClient";
import type { AgentSettings } from "../shared/types";

/**
 * Loads personal settings on mount and when the panel becomes visible again.
 *
 * @returns the current settings, their setter and any loading error.
 */
export function useAgentSettings() {
  const [settings, setSettings] = useState<AgentSettings>();
  const { error } = useRequest(async () => {
    const { data } = await client.post<{ data: AgentSettings }>(
      "/agents.settings",
      {}
    );
    setSettings(data);
  }, true);

  return {
    settings,
    setSettings,
    error: error ? errToString(error) : undefined,
  };
}
