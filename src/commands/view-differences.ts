import os from 'os';
import path from 'path';
import fse from 'fs-extra';
import vscode, { Uri } from 'vscode';

import { FileRepository } from '../repositories/file.js';
import { RepositoryFactory } from '../repository-factory.js';
import { Resource } from '../repository.js';
import { Settings } from '../settings.js';
import { EXTENSION_NAME } from '../utils/constants.js';
import { copyProfile } from '../utils/copy-profile.js';
import { hasDifferences } from '../utils/has-differences.js';
import { listAdditionalFiles } from '../utils/list-additional-files.js';

export async function viewDifferences(): Promise<void> {
	if(await RepositoryFactory.isDummy()) {
		return;
	}

	const oldRepository = await RepositoryFactory.get();

	if(oldRepository instanceof FileRepository) {
		const temporaryDir = await fse.mkdtemp(path.join(os.tmpdir(), 'sync-settings-'));
		const settings = Settings.get();
		const newRepository = new FileRepository(settings, temporaryDir);

		await newRepository.setProfile(oldRepository.profile);

		await copyProfile(null, path.join(settings.globalStorageUri.fsPath, 'repository', 'profiles'), path.join(temporaryDir, 'profiles'), newRepository);

		await newRepository.upload();

		const config = vscode.workspace.getConfiguration('syncSettings');
		const resources = config.get<string[]>('resources') ?? [Resource.Extensions, Resource.Keybindings, Resource.Settings, Resource.Snippets, Resource.UIState];
		const keybindingsPerPlatform = config.get<boolean>('keybindingsPerPlatform') ?? true;
		const diffAdditionalFiles = config.get<boolean>('diffAdditionalFiles') ?? false;

		const profileSettings = await oldRepository.loadProfileSettings();

		const diffs: Array<{ label: string; newUri: Uri; oldUri: Uri }> = [];
		const toRemoves: string[] = [];

		const oldExtensionsUri = Uri.file(oldRepository.getProfileExtensionsPath());
		const newExtensionsUri = Uri.file(newRepository.getProfileExtensionsPath());
		if(await hasDifferences(oldExtensionsUri, newExtensionsUri, toRemoves)) {
			diffs.push({
				label: 'extensions.yml',
				newUri: newExtensionsUri,
				oldUri: oldExtensionsUri,
			});
		}

		if(!profileSettings.extends) {
			if(resources.includes(Resource.Settings)) {
				const oldUri = Uri.file(oldRepository.getProfileUserSettingsPath());
				const newUri = Uri.file(newRepository.getProfileUserSettingsPath());
				if(await hasDifferences(oldUri, newUri, toRemoves)) {
					diffs.push({
						label: 'settings.json',
						newUri,
						oldUri,
					});
				}
			}

			if(resources.includes(Resource.Keybindings)) {
				const oldUri = Uri.file(oldRepository.getProfileKeybindingsPath(oldRepository.profile, keybindingsPerPlatform));
				const newUri = Uri.file(newRepository.getProfileKeybindingsPath(newRepository.profile, keybindingsPerPlatform));
				if(await hasDifferences(oldUri, newUri, toRemoves)) {
					diffs.push({
						label: 'keybindings.json',
						newUri,
						oldUri,
					});
				}
			}

			if(diffAdditionalFiles) {
				const oldDir = oldRepository.getProfileAdditionalFilesPath();
				const newDir = newRepository.getProfileAdditionalFilesPath();
				const files = await listAdditionalFiles(oldDir, newDir);

				for(const file of files) {
					const oldUri = Uri.file(path.join(oldDir, file));
					const newUri = Uri.file(path.join(newDir, file));
					if(await hasDifferences(oldUri, newUri, toRemoves)) {
						diffs.push({
							label: file,
							newUri,
							oldUri,
						});
					}
				}
			}
		}

		if(diffs.length > 0) {
			try {
				await vscode.commands.executeCommand(
					'vscode.changes',
					`${EXTENSION_NAME}: Differences`,
					diffs.map(({ label, newUri, oldUri }) => [Uri.file(label), oldUri, newUri]),
				);
			}
			catch {
				for(const { label, newUri, oldUri } of diffs) {
					await vscode.commands.executeCommand('vscode.diff', oldUri, newUri, label, { preview: false });
				}
			}
		}

		if(toRemoves.length > 0) {
			for(const path of toRemoves) {
				await fse.remove(path);
			}
		}

		if(diffs.length === 0) {
			await vscode.window.showInformationMessage(`Source: ${EXTENSION_NAME}\n\nThere is no differences.`, { modal: true });
		}
	}
	else {
		await vscode.window.showInformationMessage(`Source: ${EXTENSION_NAME}\n\nNo differences can be shown since the repository isn't defined.`, { modal: true });
	}
}
