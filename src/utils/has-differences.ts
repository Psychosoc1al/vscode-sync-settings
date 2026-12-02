import type { Uri } from 'vscode';

import fse from 'fs-extra';

async function readIfExists(filePath: string): Promise<string | undefined> { // {{{
	try {
		return await fse.readFile(filePath, 'utf8');
	}
	catch {
		return undefined;
	}
} // }}}

/**
 * Checks whether the contents of `uriA` and `uriB` differ.
 */
export async function hasDifferences(uriA: Uri, uriB: Uri): Promise<boolean> { // {{{
	return await readIfExists(uriA.fsPath) !== await readIfExists(uriB.fsPath);
} // }}}
