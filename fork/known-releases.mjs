#!/usr/bin/env node
/**
 * Leaves out the releases this version cannot know: node fork/known-releases.mjs <version>
 * Reads and writes the list scripts/corpus-assets.mjs takes, one JSON object per line.
 * A database of a newer Yuvomi is rightly refused, and the original project is often ahead.
 */
import { readFileSync } from 'node:fs';
import { compareTags } from '../scripts/corpus-assets.mjs';

const PLAIN = /^v\d+\.\d+\.\d+$/;
const own = `v${process.argv[2] ?? ''}`;
if (!PLAIN.test(own)) {
  console.error(`Not a version: '${process.argv[2] ?? ''}'`);
  process.exit(1);
}
for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
  const { tag } = JSON.parse(line);
  if (PLAIN.test(tag) && compareTags(tag, own) <= 0) console.log(line);
}
