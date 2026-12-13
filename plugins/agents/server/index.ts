import { Hook, PluginManager } from "@server/utils/PluginManager";
import config from "../plugin.json";
import api from "./api/agents";

PluginManager.add({ ...config, type: Hook.API, value: api });
