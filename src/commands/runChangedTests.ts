import { patchCoordinates } from '@mattbusel/throng-review/coordinates';
import { extensions, TestItem, TestRunRequest, TextEditor, Uri, window } from 'vscode';
import { runTests } from '../controller/testController';
import { dataCache } from '../controller/testItemDataCache';
import { updateItemForDocument } from '../controller/utils';
import { TestLevel } from '../java-test-runner.api';

interface GitRepository {
    diffWithHEAD(path: string): Promise<string>;
}

interface GitExtension {
    getAPI(version: 1): { getRepository(uri: Uri): GitRepository | null };
}

export async function runChangedTests(): Promise<void> {
    const editor: TextEditor | undefined = window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'java') {
        return;
    }
    const { document } = editor;
    const { uri, version } = document;
    if (document.isDirty || uri.scheme !== 'file') {
        void window.showInformationMessage('Save a Java test file before running changed declarations.');
        return;
    }
    const git: GitExtension | undefined = await extensions.getExtension<GitExtension>('vscode.git')?.activate();
    const repo: GitRepository | null | undefined = git?.getAPI(1).getRepository(uri);
    if (!repo) {
        void window.showInformationMessage('Open a Java test file in a Git repository.');
        return;
    }
    const lines: Set<number> = new Set();
    try {
        for (const row of patchCoordinates(await repo.diffWithHEAD(uri.fsPath))) {
            if (row.type === 'added') {
                lines.add(row.newLine - 1);
            }
        }
    } catch {
        void window.showWarningMessage('Could not compare the Java test file with HEAD.');
        return;
    }
    const methods: TestItem[] = [];
    const visit: (item: TestItem) => void = (item: TestItem): void => {
        if (dataCache.get(item)?.testLevel === TestLevel.Method) {
            if (item.uri?.toString() === uri.toString() && item.range && lines.has(item.range.start.line)) {
                methods.push(item);
            }
            return;
        }
        item.children.forEach(visit);
    };
    if (lines.size > 0) {
        (await updateItemForDocument(uri)).forEach(visit);
    }
    if (editor !== window.activeTextEditor || document.version !== version) {
        return;
    }
    if (!methods.length) {
        void window.showInformationMessage('No Java test declarations changed since HEAD.');
        return;
    }
    await runTests(new TestRunRequest(methods, undefined), { isDebug: false });
}
