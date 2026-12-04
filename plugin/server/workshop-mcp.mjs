#!/usr/bin/env node
// Starts Workshop's MCP server (`workshop mcp serve`, docs/manager-mcp.md) from the plugin. The plugin is copied
// away from Workshop when installed, so find-workshop.mjs finds Workshop on this computer first.
import { pathToFileURL } from 'node:url';
import { findWorkshop } from './find-workshop.mjs';

const file = findWorkshop();
if (!file) {
  process.stderr.write('Workshop is not installed on this computer (no workshop command in ~/.workshop/bin). Install it from https://github.com/adavidson21/workshop, or set WORKSHOP_REPO to its folder.\n');
  process.exit(1);
}
const { main } = await import(pathToFileURL(file).href);
process.exitCode = await main(['mcp', 'serve']);
