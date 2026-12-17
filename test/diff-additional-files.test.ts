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

	describe('ignoredAdditionalFiles', () => {
		it('excludes matching relative and configured patterns during upload', async () => { // {{{
			vol.fromJSON({
				'/home/mydir/keep.json': '{"keep": true}',
				'/home/mydir/debug.log': 'log',
				'/home/mydir/temp.bak': 'bak',
				'/home/mydir/cache/blob.bin': 'binary',
				'/home/mydir/sub/secret.json': 'secret',
				'/home/otherdir/cache/keep.txt': 'keep-other',
				'/home/skip.json': '{"skip": true}',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/mydir', '~/otherdir', '~/skip.json'],
				'syncSettings.ignoredAdditionalFiles': [
					'*.{log,bak}',
					'~/mydir/cache/**',
					'sub/secret.json',
					'~/skip.json',
				],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-mydir/keep.json')).to.be.true;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-mydir/debug.log')).to.be.false;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-mydir/temp.bak')).to.be.false;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-mydir/cache')).to.be.false;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-mydir/sub/secret.json')).to.be.false;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-otherdir/cache/keep.txt')).to.be.true;
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-skip.json')).to.be.false;
			expect(vol.readFileSync('/repository/profiles/main/.sync.yml', 'utf8')).to.include('ignoredAdditionalFiles');
		}); // }}}

		it('does not copy excluded files into temp dir or report diffs in viewDifferences and review', async () => { // {{{
			vol.fromJSON({
				'/home/mydir/keep.json': '{"v": 1}',
				'/home/mydir/cache/huge.bin': 'v1',
				'/home/mydir/nested/app.log': 'line1',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/mydir'],
				'syncSettings.diffAdditionalFiles': true,
				'syncSettings.ignoredAdditionalFiles': ['cache/**', '*.log'],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			// Modifying only excluded files yields no differences in viewDifferences or review
			vol.writeFileSync('/home/mydir/cache/huge.bin', 'v2', { encoding: 'utf8' });
			vol.writeFileSync('/home/mydir/nested/app.log', 'line2', { encoding: 'utf8' });

			await viewDifferences();
			expect(vscode.changesCalls).to.eql([]);
			expect(vscode.infoMessages).to.have.lengthOf(1);
			expect(vscode.infoMessages[0]).to.include('There is no differences.');

			vscode.reset();
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/mydir'],
				'syncSettings.diffAdditionalFiles': true,
				'syncSettings.ignoredAdditionalFiles': ['cache/**', '*.log'],
			});

			await review();
			expect(vscode.infoMessages).to.eql([]);

			// Modifying an included file opens diff and temp dir must not contain excluded files
			vol.writeFileSync('/home/mydir/keep.json', '{"v": 2}', { encoding: 'utf8' });

			await viewDifferences();
			expectUnifiedDiff([path.join('~-mydir', 'keep.json')]);

			const [[, , newUri]] = vscode.changesCalls[0].resources;
			const tempAdditionalsDir = path.dirname(newUri!.query);
			expect(vol.existsSync(path.join(tempAdditionalsDir, 'cache'))).to.be.false;
			expect(vol.existsSync(path.join(tempAdditionalsDir, 'nested', 'app.log'))).to.be.false;
		}); // }}}

		it('skips excluded files and missing fully-excluded entries during download', async () => { // {{{
			vol.fromJSON({
				'/repository/profiles/main/.sync.yml': [
					'additionalFiles:',
					'  - ~/mydir',
					'  - ~/skip.json',
					'ignoredAdditionalFiles:',
					'  - cache/**',
					'  - "*.log"',
					'  - ~/skip.json',
				].join('\n'),
				'/repository/profiles/main/data/additionals/~-mydir/keep.json': '{"ok": true}',
				'/repository/profiles/main/data/additionals/~-mydir/cache/old.bin': 'ignored',
				'/repository/profiles/main/data/additionals/~-mydir/app.log': 'ignored',
			});

			const repository = await RepositoryFactory.get();
			await repository.download();

			expect(vol.readFileSync('/home/mydir/keep.json', 'utf8')).to.eql('{"ok": true}');
			expect(vol.existsSync('/home/mydir/cache')).to.be.false;
			expect(vol.existsSync('/home/mydir/app.log')).to.be.false;
			expect(vol.existsSync('/home/skip.json')).to.be.false;
		}); // }}}
	});

	describe('additionalFiles globs', () => {
		it('uploads matching files and directories while respecting ignoredAdditionalFiles', async () => { // {{{
			vol.fromJSON({
				'/home/a.json': '{"a": 1}',
				'/home/b.txt': 'ignore-txt',
				'/home/skills/alpha/SKILL.md': '# alpha',
				'/home/skills/alpha/.venv/pkg.py': 'venv',
				'/home/skills/beta/SKILL.md': '# beta',
				'/home/skills/README.md': 'root-file',
				'/home/docs/sub/guide.md': '# guide',
				'/home/docs/sub/notes.txt': 'notes',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': [
					'~/*.json',
					'~/skills/*/',
					'~/docs/**/*.md',
				],
				'syncSettings.ignoredAdditionalFiles': [
					'.venv',
				],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			expect(vol.readFileSync('/repository/profiles/main/data/additionals/~/a.json', 'utf8')).to.eql('{"a": 1}');
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~/b.txt')).to.be.false;
			expect(vol.readFileSync('/repository/profiles/main/data/additionals/~-skills/alpha/SKILL.md', 'utf8')).to.eql('# alpha');
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-skills/alpha/.venv')).to.be.false;
			expect(vol.readFileSync('/repository/profiles/main/data/additionals/~-skills/beta/SKILL.md', 'utf8')).to.eql('# beta');
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-skills/README.md')).to.be.false;
			expect(vol.readFileSync('/repository/profiles/main/data/additionals/~-docs/sub/guide.md', 'utf8')).to.eql('# guide');
			expect(vol.existsSync('/repository/profiles/main/data/additionals/~-docs/sub/notes.txt')).to.be.false;
		}); // }}}

		it('restores glob-matched additional files on download', async () => { // {{{
			vol.fromJSON({
				'/repository/profiles/main/.sync.yml': [
					'additionalFiles:',
					'  - ~/*.json',
					'  - ~/skills/*/',
					'ignoredAdditionalFiles:',
					'  - .venv',
				].join('\n'),
				'/repository/profiles/main/data/additionals/~/a.json': '{"a": 1}',
				'/repository/profiles/main/data/additionals/~-skills/alpha/SKILL.md': '# alpha',
				'/repository/profiles/main/data/additionals/~-skills/alpha/.venv/pkg.py': 'venv',
			});

			const repository = await RepositoryFactory.get();
			await repository.download();

			expect(vol.readFileSync('/home/a.json', 'utf8')).to.eql('{"a": 1}');
			expect(vol.readFileSync('/home/skills/alpha/SKILL.md', 'utf8')).to.eql('# alpha');
			expect(vol.existsSync('/home/skills/alpha/.venv')).to.be.false;
		}); // }}}

		it('diffs glob-matched additional files in viewDifferences', async () => { // {{{
			vol.fromJSON({
				'/home/skills/alpha/SKILL.md': '# alpha v1',
				'/home/skills/alpha/.venv/pkg.py': 'v1',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~/skills/*/'],
				'syncSettings.diffAdditionalFiles': true,
				'syncSettings.ignoredAdditionalFiles': ['.venv'],
			});

			const repository = await RepositoryFactory.get();
			await repository.upload();

			vol.writeFileSync('/home/skills/alpha/SKILL.md', '# alpha v2', { encoding: 'utf8' });
			vol.writeFileSync('/home/skills/alpha/.venv/pkg.py', 'v2', { encoding: 'utf8' });

			await viewDifferences();

			expectUnifiedDiff([path.join('~-skills', 'alpha', 'SKILL.md')]);
		}); // }}}

		it('rejects glob patterns that match zokugun.sync-settings/settings.yml', async () => { // {{{
			vol.fromJSON({
				'/globalStorage/zokugun.sync-settings/settings.yml': 'profile: main',
			});
			vscode.setSettings({
				'syncSettings.additionalFiles': ['~globalStorage/*/settings.yml'],
			});

			const repository = await RepositoryFactory.get();

			await expect(repository.upload()).to.be.rejectedWith('The file `zokugun.sync-settings/settings.yml` mustn\'t be synchronized.');
		}); // }}}
	});
});
