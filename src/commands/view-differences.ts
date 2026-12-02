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
import { exists } from '../utils/exists.js';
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
		const deletedUri = Uri.file(path.join(temporaryDir, 'deleted'));

		const resolve = async (uri: Uri): Promise<Uri> => {
			if(await exists(uri.fsPath)) {
				return uri;
			}

			await fse.writeFile(deletedUri.fsPath, 'This file has been deleted', 'utf8');

			return deletedUri;
		};

		const addDiff = async (label: string, oldUri: Uri, newUri: Uri): Promise<void> => {
			if(await hasDifferences(oldUri, newUri)) {
				diffs.push({
					label,
					newUri: await resolve(newUri),
					oldUri: await resolve(oldUri),
				});
			}
		};

		await addDiff('extensions.yml', Uri.file(oldRepository.getProfileExtensionsPath()), Uri.file(newRepository.getProfileExtensionsPath()));

		if(!profileSettings.extends) {
			if(resources.includes(Resource.Settings)) {
				await addDiff('settings.json', Uri.file(oldRepository.getProfileUserSettingsPath()), Uri.file(newRepository.getProfileUserSettingsPath()));
			}

			if(resources.includes(Resource.Keybindings)) {
				await addDiff('keybindings.json', Uri.file(oldRepository.getProfileKeybindingsPath(oldRepository.profile, keybindingsPerPlatform)), Uri.file(newRepository.getProfileKeybindingsPath(newRepository.profile, keybindingsPerPlatform)));
			}

			if(diffAdditionalFiles) {
				const oldDir = oldRepository.getProfileAdditionalFilesPath();
				const newDir = newRepository.getProfileAdditionalFilesPath();

				for(const file of await listAdditionalFiles(oldDir, newDir)) {
					await addDiff(file, Uri.file(path.join(oldDir, file)), Uri.file(path.join(newDir, file)));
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

		if(diffs.length === 0) {
			await vscode.window.showInformationMessage(`Source: ${EXTENSION_NAME}\n\nThere is no differences.`, { modal: true });
		}
	}
	else {
		await vscode.window.showInformationMessage(`Source: ${EXTENSION_NAME}\n\nNo differences can be shown since the repository isn't defined.`, { modal: true });
	}
}
