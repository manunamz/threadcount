// Runs through the Claude API. Used when ANTHROPIC_API_KEY is set.
import Anthropic from '@anthropic-ai/sdk';
import { engine } from './claude.js';

export const run = engine(new Anthropic());
