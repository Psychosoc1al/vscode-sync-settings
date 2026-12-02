import type { Uri } from 'vscode';

import fse from 'fs-extra';

async function readIfExists(filePath: string): Promise<Buffer | undefined> { // {{{
	try {
		return await fse.readFile(filePath);
	}
	catch {
		return undefined;
	}
} // }}}

/**
 * Checks whether the contents of `uriA` and `uriB` differ.
 */
export async function hasDifferences(uriA: Uri, uriB: Uri): Promise<boolean> { // {{{
	const contentA = await readIfExists(uriA.fsPath);
	const contentB = await readIfExists(uriB.fsPath);

	if(!contentA || !contentB) {
		return contentA !== contentB;
	}

	return !contentA.equals(contentB);
} // }}}
