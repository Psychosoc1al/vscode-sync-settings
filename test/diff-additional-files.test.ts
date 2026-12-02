import { expect } from 'chai';
import { vol } from 'memfs';
import path from 'path';

import { context } from './mocks/context.js';
import * as vscode from './mocks/vscode.js';
import { RepositoryFactory, review, Settings, viewDifferences } from './rewires/repository.js';
import { fixtures } from './utils/fixtures.js';

function expectUnifiedDiff(expectedLabels: string[]): void { // {{{
	expect(vscode.diffTitles).to.eql([]);
	expect(vscode.changesCalls).to.have.lengthOf(1);
	expect(vscode.changesCalls[0].title).to.eql('Sync Settings: Differences');
	expect(vscode.changesCalls[0].resources.map(([uri]) => uri.path)).to.eql(expectedLabels.map((label) => vscode.vscode.Uri.file(label).path));
	for(const [, oldUri, newUri] of vscode.changesCalls[0].resources) {
		expect(oldUri!.path).to.eql(newUri!.path);
	}
} // }}}

describe('diffAdditionalFiles', () => {
	const settingsFxt = fixtures('settings');

	beforeEach(async () => { // {{{
		vol.reset();
		vscode.reset();

		vol.fromJSON({
			'/globalStorage/extension/settings.yml': settingsFxt.yml.default,
			'/tmp/.keep': '',
		});

		await RepositoryFactory.reset();
		await Settings.load(context);
	}); // }}}

	describe('viewDifferences', () => {
		it('ignores additional files by default', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/extra.json', '{"a": 2}', { encoding: 'utf8' });

			await viewDifferences();

			expect(vscode.changesCalls).to.eql([]);
			expect(vscode.diffTitles).to.eql([]);
			expect(vscode.infoMessages).to.have.lengthOf(1);
			expect(vscode.infoMessages[0]).to.include('There is no differences.');
		}); // }}}

		it('diffs modified additional files when enabled', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/extra.json', '{"a": 2}', { encoding: 'utf8' });

			await viewDifferences();

			expectUnifiedDiff(['~-extra.json']);
			expect(vscode.infoMessages).to.eql([]);
		}); // }}}

		it('reports no differences when additional files are identical', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			await viewDifferences();

			expect(vscode.changesCalls).to.eql([]);
			expect(vscode.diffTitles).to.eql([]);
			expect(vscode.infoMessages).to.have.lengthOf(1);
			expect(vscode.infoMessages[0]).to.include('There is no differences.');
		}); // }}}

		it('diffs newly added additional files and removes placeholder', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.unlinkSync('/repository/profiles/main/data/additionals/~-extra.json');

			await viewDifferences();

			expectUnifiedDiff(['~-extra.json']);
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-extra.json')).to.be.false;

			const [[, oldUri, newUri]] = vscode.changesCalls[0].resources;
			expect(vol.existsSync(oldUri!.query)).to.be.true;
			expect(vol.existsSync(newUri!.query)).to.be.true;
		}); // }}}

		it('diffs removed additional files', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/repository/profiles/main/data/additionals/~-removed.json', '{"old": true}', { encoding: 'utf8' });

			await viewDifferences();

			expectUnifiedDiff(['~-removed.json']);

			const [[, oldUri, newUri]] = vscode.changesCalls[0].resources;
			expect(vol.existsSync(oldUri!.query)).to.be.true;
			expect(vol.existsSync(newUri!.query)).to.be.true;
		}); // }}}

		it('diffs nested files when an additional entry is a directory', async () => { // {{{
			vol.fromJSON({
				'/home/mydir/sub/config.json': '{"v": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/mydir'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/mydir/sub/config.json', '{"v": 2}', { encoding: 'utf8' });

			await viewDifferences();

			expectUnifiedDiff([path.join('~-mydir', 'sub', 'config.json')]);
		}); // }}}

		it('opens all changed files in a single unified diff tab', async () => { // {{{
			vol.fromJSON({
				'/home/a.json': '{"a": 1}',
				'/home/b.json': '{"b": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/a.json', '~/b.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/a.json', '~/b.json'],
				'syncSettings.diffAdditionalFiles': true,
				'syncSettings.notification': 'patch',
			});
			vol.writeFileSync('/home/a.json', '{"a": 2}', { encoding: 'utf8' });
			vol.writeFileSync('/home/b.json', '{"b": 2}', { encoding: 'utf8' });

			await viewDifferences();

			expectUnifiedDiff(['settings.json', '~-a.json', '~-b.json']);
		}); // }}}
	});

	describe('review', () => {
		it('ignores additional files by default', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/extra.json', '{"a": 2}', { encoding: 'utf8' });

			await review();

			expect(vscode.infoMessages).to.eql([]);
		}); // }}}

		it('prompts when an additional file changed and setting is enabled', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/extra.json', '{"a": 2}', { encoding: 'utf8' });

			await review();

			expect(vscode.infoMessages).to.have.lengthOf(1);
			expect(vscode.infoMessages[0]).to.include('Your settings have been modified');
		}); // }}}

		it('does not prompt when additional files are identical', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			await review();

			expect(vscode.infoMessages).to.eql([]);
		}); // }}}

		it('cleans up placeholder when an additional file is newly added', async () => { // {{{
			vol.fromJSON({
				'/home/extra.json': '{"a": 1}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/extra.json'],
				'syncSettings.diffAdditionalFiles': true,
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.unlinkSync('/repository/profiles/main/data/additionals/~-extra.json');

			await review();

			expect(vscode.infoMessages).to.have.lengthOf(1);
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-extra.json')).to.be.false;
		}); // }}}
	});
});
