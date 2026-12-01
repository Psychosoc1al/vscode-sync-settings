import path from 'path';
import fse from 'fs-extra';

import { exists } from './exists.js';

/**
 * Recursively collects all file paths relative to `rootDir`.
 */
async function collectRelativeFiles(rootDir: string, currentDir: string, files: Set<string>): Promise<void> { // {{{
	if(!await exists(currentDir)) {
		return;
	}

	const entries = await fse.readdir(currentDir, { withFileTypes: true });

	for(const entry of entries) {
		const fullPath = path.join(currentDir, entry.name);

		if(entry.isDirectory()) {
			await collectRelativeFiles(rootDir, fullPath, files);
		}
		else {
			files.add(path.relative(rootDir, fullPath));
		}
	}
} // }}}

/**
 * Returns the sorted union of all relative file paths present in `oldDir` and `newDir`.
 */
export async function listAdditionalFiles(oldDir: string, newDir: string): Promise<string[]> { // {{{
	const files = new Set<string>();

	await collectRelativeFiles(oldDir, oldDir, files);
	await collectRelativeFiles(newDir, newDir, files);

	return [...files].sort((a, b) => a.localeCompare(b));
} // }}}
