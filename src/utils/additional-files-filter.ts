import path from 'path';
import fse from 'fs-extra';
import picomatch from 'picomatch';

import { exists } from './exists.js';

/**
 * Expands raw exclusion glob patterns into normalized `picomatch` patterns.
 *
 * - Patterns without `/` match at any depth (e.g. `*.log`, `node_modules`).
 * - Patterns with `/` match from the start of either the relative path inside an additional
 *   directory or the configured path (e.g. `cache/**`, `~/mydir/cache/**`).
 * - Trailing `/**` is also matched as the directory itself so `fse.copy` prunes it before traversing.
 */
function expandPatterns(ignoredPatterns: string[]): string[] { // {{{
	const patterns: string[] = [];

	for(const raw of ignoredPatterns) {
		const normalized = raw.replaceAll('\\', '/').replace(/\/+$/, '');
		if(normalized.length === 0) {
			continue;
		}

		const hasSlash = normalized.includes('/');
		const base = normalized.endsWith('/**') && normalized.length > 3 ? normalized.slice(0, -3) : normalized;

		if(hasSlash) {
			patterns.push(base, `${base}/**`);
		}
		else {
			patterns.push(`**/${base}`, `**/${base}/**`);
		}
	}

	return patterns;
} // }}}

/**
 * Creates a filter callback for `fs-extra`'s `copy` that excludes any file or directory
 * matching `ignoredPatterns`. Returning `false` for a directory prevents `fs-extra` from
 * traversing or copying its contents.
 *
 * Returns `undefined` when no valid patterns are configured.
 */
export function createAdditionalFileFilter(
	configuredEntry: string,
	rootDir: string,
	ignoredPatterns: string[],
): ((src: string) => boolean) | undefined { // {{{
	const patterns = expandPatterns(ignoredPatterns);
	if(patterns.length === 0) {
		return undefined;
	}

	const isMatch = picomatch(patterns, { dot: true });
	const normalizedEntry = configuredEntry.replaceAll('\\', '/').replace(/\/+$/, '');

	return (src: string): boolean => {
		const relativePath = path.relative(rootDir, src).replaceAll('\\', '/');
		const configuredPath = relativePath ? `${normalizedEntry}/${relativePath}` : normalizedEntry;

		if((relativePath && isMatch(relativePath)) || isMatch(configuredPath)) {
			return false;
		}

		return true;
	};
} // }}}

/**
 * Inspects an `additionalFiles` entry to determine whether it contains glob syntax
 * and splits it into its static `base` prefix and relative `glob` pattern.
 */
export function scanAdditionalFileGlob(file: string): { base: string; glob: string; isGlob: boolean } { // {{{
	const { base, glob, isGlob } = picomatch.scan(file);

	return { base, glob, isGlob };
} // }}}

/**
 * Walks `sourceRoot` for entries matching `globPattern` and copies them to `destinationRoot`,
 * preserving paths relative to `sourceRoot` while pruning any paths matching `ignoredPatterns`.
 */
export async function copyGlobAdditionalFiles(
	baseEntry: string,
	sourceRoot: string,
	destinationRoot: string,
	globPattern: string,
	ignoredPatterns: string[],
	forbidSettingsYml: boolean = false,
): Promise<void> { // {{{
	if(!await exists(sourceRoot)) {
		return;
	}

	const dirsOnly = globPattern.endsWith('/');
	const cleanGlob = dirsOnly ? globPattern.replace(/\/+$/, '') : globPattern;
	const isMatch = picomatch(cleanGlob, { dot: true });
	const ignoreFilter = createAdditionalFileFilter(baseEntry, sourceRoot, ignoredPatterns);
	const maxDepth = cleanGlob.includes('**') ? Number.POSITIVE_INFINITY : cleanGlob.split('/').length;
	const normalizedBase = baseEntry.replaceAll('\\', '/').replace(/\/+$/, '');

	const copyFilter = (src: string): boolean => {
		if(ignoreFilter && !ignoreFilter(src)) {
			return false;
		}

		if(forbidSettingsYml) {
			const rel = path.relative(sourceRoot, src).replaceAll('\\', '/');
			const configuredPath = rel ? `${normalizedBase}/${rel}` : normalizedBase;
			if(configuredPath.endsWith('/zokugun.sync-settings/settings.yml')) {
				throw new Error('The file `zokugun.sync-settings/settings.yml` mustn\'t be synchronized.');
			}
		}

		return true;
	};

	const walk = async (currentDir: string, depth: number): Promise<void> => {
		const entries = await fse.readdir(currentDir, { withFileTypes: true });

		for(const entry of entries) {
			const fullPath = path.join(currentDir, entry.name);

			if(!copyFilter(fullPath)) {
				continue;
			}

			const relativePath = path.relative(sourceRoot, fullPath).replaceAll('\\', '/');
			const isDirectory = entry.isDirectory();

			if((!dirsOnly || isDirectory) && isMatch(relativePath)) {
				await fse.copy(fullPath, path.join(destinationRoot, relativePath), {
					filter: copyFilter,
					preserveTimestamps: true,
				});
			}
			else if(isDirectory && depth < maxDepth) {
				await walk(fullPath, depth + 1);
			}
		}
	};

	await walk(sourceRoot, 1);
} // }}}
