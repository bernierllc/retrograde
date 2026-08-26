#!/usr/bin/env node
import { Command } from 'commander';
import { extractCommand } from './commands/extract';

export function createCLI(): Command {
  const program = new Command();

  program
    .name('retrograde')
    .description('Extract design tokens from code and generate Figma Tokens JSON')
    .version('0.1.0');

  program
    .command('extract')
    .description('Extract tokens from current directory')
    .option('-m, --mode <mode>', 'Analysis mode: quick, balanced, or thorough')
    .option('--no-interactive', 'Skip interactive questions')
    .option('-o, --output <path>', 'Output file path', './figma-tokens.json')
    .option('--no-report', 'Skip generating report')
    .option('--no-audit', 'Skip generating audit/cleanup tasks')
    .action(async (options) => {
      try {
        await extractCommand(options);
      } catch {
        // extractCommand already printed the message and the help links;
        // exit non-zero so CI fails on it instead of an unhandled rejection.
        process.exitCode = 1;
      }
    });

  return program;
}

// Run CLI if executed directly
if (require.main === module) {
  createCLI().parse(process.argv);
}
