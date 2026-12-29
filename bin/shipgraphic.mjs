#!/usr/bin/env node
import { runCliMain } from "../src/cli.mjs";

const code = await runCliMain(process.argv.slice(2));
process.exitCode = code;
