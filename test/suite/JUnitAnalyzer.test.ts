// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT license.

'use strict';

import * as assert from 'assert';
import * as sinon from 'sinon';
import { MarkdownString, Range, TestController, TestMessage, TestRunRequest, tests, Uri, workspace } from 'vscode';
import { JUnitRunnerResultAnalyzer } from '../../src/runners/junitRunner/JUnitRunnerResultAnalyzer';
import { generateTestItem } from './utils';
import { TestKind, TestLevel, IRunTestContext } from '../../src/java-test-runner.api';
import { dataCache } from '../../src/controller/testItemDataCache';
import * as controllerUtils from '../../src/controller/utils';

// tslint:disable: only-arrow-functions
// tslint:disable: no-object-literal-type-assertion
suite('JUnit Runner Analyzer Tests', () => {

    let testController: TestController;

    setup(() => {
        testController = tests.createTestController('testController', 'Mock Test');
    });

    teardown(() => {
        testController.dispose();
    });

    test("test JUnit 4 passed result", () => {
        const testItem = generateTestItem(testController, 'junit@junit4.TestAnnotation#shouldPass', TestKind.JUnit);
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,shouldPass(junit4.TestAnnotation),false,1,false,-1,shouldPass(junit4.TestAnnotation),,
%TESTS  1,shouldPass(junit4.TestAnnotation)
%TESTE  1,shouldPass(junit4.TestAnnotation)
%RUNTIME15`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(passedSpy, testItem, sinon.match.number);
    });

    // A JUnit 4 runner may run a method once per configuration and label each run, e.g. `shouldPass[config]`.
    // When only that method runs, the runner reports no enclosing suite.
    test("test JUnit 4 result of a single method run labeled by its runner", () => {
        const testItem = generateTestItem(testController, 'junit@junit4.ConfiguredTest#shouldPass', TestKind.JUnit);
        const invocation = testController.createTestItem('junit@junit4.ConfiguredTest#shouldPass[config]', 'shouldPass[config]');
        testItem.children.add(invocation);
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,shouldPass[config](junit4.ConfiguredTest),false,1,false,-1,shouldPass[config](junit4.ConfiguredTest),,
%TESTS  1,shouldPass[config](junit4.ConfiguredTest)
%TESTE  1,shouldPass[config](junit4.ConfiguredTest)
%RUNTIME15`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        const enlistStub = sinon.stub(analyzer, 'enlistDynamicMethodToTestMapping').returns(invocation);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(enlistStub, 'junit@junit4.ConfiguredTest#shouldPass[config]', testItem);
        sinon.assert.calledWith(passedSpy, invocation, sinon.match.number);
    });

    // Output of the `Parameterized` runner for a run of one method: each labeled run sits in its own suite.
    test("test JUnit 4 labeled runs inside suites stay in their suites", () => {
        const classItem = testController.createTestItem('junit@junit4.ParameterizedTest', 'ParameterizedTest');
        dataCache.set(classItem, { jdtHandler: '', fullName: 'junit4.ParameterizedTest', projectName: 'junit', testLevel: TestLevel.Class, testKind: TestKind.JUnit });
        const testItem = generateTestItem(testController, 'junit@junit4.ParameterizedTest#testSquare', TestKind.JUnit);
        testController.items.add(classItem);
        classItem.children.add(testItem);
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,junit4.ParameterizedTest,true,1,false,-1,junit4.ParameterizedTest,,
%TSTTREE2,[0],true,1,false,-1,[0],,
%TSTTREE3,testSquare[0](junit4.ParameterizedTest),false,1,false,-1,testSquare[0](junit4.ParameterizedTest),,
%TESTS  3,testSquare[0](junit4.ParameterizedTest)
%TESTE  3,testSquare[0](junit4.ParameterizedTest)
%RUNTIME10`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };
        const createStub = sinon.stub(controllerUtils, 'createTestItem').callsFake((metaInfo, parent) => {
            const item = testController.createTestItem(metaInfo.id, metaInfo.label);
            parent?.children.add(item);
            return item;
        });

        try {
            const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
            const enlistStub = sinon.stub(analyzer, 'enlistDynamicMethodToTestMapping');
            analyzer.analyzeData(testRunnerOutput);

            sinon.assert.notCalled(enlistStub);
            const suite = classItem.children.get('junit@[0]');
            const invocation = suite?.children.get('junit@junit4.ParameterizedTest#testSquare[0]');
            assert.ok(invocation, 'the labeled run is placed in its suite');
            sinon.assert.calledWith(passedSpy, invocation, sinon.match.number);
        } finally {
            createStub.restore();
        }
    });

    test("test JUnit 4 failed result", () => {
        const testItem = generateTestItem(testController, 'junit@junit4.TestAnnotation#shouldFail', TestKind.JUnit);
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const failedSpy = sinon.spy(testRun, 'failed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,shouldFail(junit4.TestAnnotation),false,1,false,-1,shouldFail(junit4.TestAnnotation),,
%TESTS  1,shouldFail(junit4.TestAnnotation)
%FAILED 1,shouldFail(junit4.TestAnnotation)
%TRACES 
java.lang.AssertionError
at org.junit.Assert.fail(Assert.java:87)
at org.junit.Assert.assertTrue(Assert.java:42)
at org.junit.Assert.assertTrue(Assert.java:53)
at junit4.TestAnnotation.shouldFail(TestAnnotation.java:15)
%TRACEE 
%TESTE  1,shouldFail(junit4.TestAnnotation)
%RUNTIME20;`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(failedSpy, testItem, sinon.match.any, sinon.match.number);
        const testMessage = failedSpy.getCall(0).args[1] as TestMessage;
        assert.ok((testMessage.message as MarkdownString).value.includes('junit4.TestAnnotation.shouldFail([TestAnnotation.java:15](command:_java.test.openStackTrace?%5B%22at%20junit4.TestAnnotation.shouldFail(TestAnnotation.java%3A15)%22%2C%22junit%22%5D))'));
    });

    test("test stacktrace should be simplified", () => {
        const testItem = generateTestItem(testController, 'junit@App#name', TestKind.JUnit);
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const failedSpy = sinon.spy(testRun, 'failed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,name(App),false,1,false,-1,name(App),,
%TESTS  1,name(App)
%FAILED 1,name(App)
%TRACES 
java.lang.AssertionError: expected:<1> but was:<2>
        at org.junit.Assert.fail(Assert.java:89)
        at org.junit.Assert.failNotEquals(Assert.java:835)
        at org.junit.Assert.assertEquals(Assert.java:647)
        at org.junit.Assert.assertEquals(Assert.java:633)
        at App.name(App.java:10)
        at java.base/jdk.internal.reflect.NativeMethodAccessorImpl.invoke0(Native Method)
        at java.base/jdk.internal.reflect.NativeMethodAccessorImpl.invoke(NativeMethodAccessorImpl.java:62)
        at java.base/jdk.internal.reflect.DelegatingMethodAccessorImpl.invoke(DelegatingMethodAccessorImpl.java:43)
        at java.base/java.lang.reflect.Method.invoke(Method.java:566)
        at org.junit.runners.model.FrameworkMethod$1.runReflectiveCall(FrameworkMethod.java:59)
        at org.junit.internal.runners.model.ReflectiveCallable.run(ReflectiveCallable.java:12)
        at org.junit.runners.model.FrameworkMethod.invokeExplosively(FrameworkMethod.java:56)
        at org.junit.internal.runners.statements.InvokeMethod.evaluate(InvokeMethod.java:17)
        at org.junit.runners.ParentRunner$3.evaluate(ParentRunner.java:306)
        at org.junit.runners.BlockJUnit4ClassRunner$1.evaluate(BlockJUnit4ClassRunner.java:100)
        at org.junit.runners.ParentRunner.runLeaf(ParentRunner.java:366)
        at org.junit.runners.BlockJUnit4ClassRunner.runChild(BlockJUnit4ClassRunner.java:103)
        at org.junit.runners.BlockJUnit4ClassRunner.runChild(BlockJUnit4ClassRunner.java:63)
        at org.junit.runners.ParentRunner$4.run(ParentRunner.java:331)
        at org.junit.runners.ParentRunner$1.schedule(ParentRunner.java:79)
        at org.junit.runners.ParentRunner.runChildren(ParentRunner.java:329)
        at org.junit.runners.ParentRunner.access$100(ParentRunner.java:66)
        at org.junit.runners.ParentRunner$2.evaluate(ParentRunner.java:293)
        at org.junit.runners.ParentRunner$3.evaluate(ParentRunner.java:306)
        at org.junit.runners.ParentRunner.run(ParentRunner.java:413)
        at org.eclipse.jdt.internal.junit4.runner.JUnit4TestReference.run(JUnit4TestReference.java:89)
        at org.eclipse.jdt.internal.junit.runner.TestExecution.run(TestExecution.java:40)
        at org.eclipse.jdt.internal.junit.runner.RemoteTestRunner.runTests(RemoteTestRunner.java:529)
        at org.eclipse.jdt.internal.junit.runner.RemoteTestRunner.runTests(RemoteTestRunner.java:756)
        at org.eclipse.jdt.internal.junit.runner.RemoteTestRunner.run(RemoteTestRunner.java:452)
        at org.eclipse.jdt.internal.junit.runner.RemoteTestRunner.main(RemoteTestRunner.java:210)
%TRACEE 
%TESTE  1,name(App)
%RUNTIME58`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(failedSpy, testItem, sinon.match.any, sinon.match.number);
        const testMessage = failedSpy.getCall(1).args[1] as TestMessage;
        const stringLiteral = (testMessage.message as MarkdownString).value;
        assert.ok(stringLiteral.split('<br/>').length === 3);
    });

    test("test message location should be inside the test case when it's covered", () => {
        const testItem = generateTestItem(testController, 'junit@junit4.TestAnnotation#shouldFail', TestKind.JUnit, new Range(10, 0, 16, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const erroredSpy = sinon.spy(testRun, 'errored');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,shouldFail(junit4.TestAnnotation),false,1,false,-1,shouldFail(junit4.TestAnnotation),,
%TESTS  1,shouldFail(junit4.TestAnnotation)
%ERROR  1,shouldFail(junit4.TestAnnotation)
%TRACES 
java.lang.RuntimeException
        at junit4.TestAnnotation.fail2(TestAnnotation.java:23)
        at junit4.TestAnnotation.fail(TestAnnotation.java:19)
        at junit4.TestAnnotation.shouldFail(TestAnnotation.java:15)
        at sun.reflect.NativeMethodAccessorImpl.invoke0(Native Method)
        at sun.reflect.NativeMethodAccessorImpl.invoke(NativeMethodAccessorImpl.java:62)
%TRACEE 
%TESTE  1,shouldFail(junit4.TestAnnotation)
%RUNTIME16`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(erroredSpy, testItem, sinon.match.any);
        const testMessage = erroredSpy.getCall(0).args[1] as TestMessage;
        assert.strictEqual(testMessage.location?.range.start.line, 14);
    });

    test("test message location should at the test header when it's out of the test", () => {
        const testItem = generateTestItem(testController, 'junit@junit4.TestAnnotation#shouldFail', TestKind.JUnit, new Range(8, 0, 10, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const erroredSpy = sinon.spy(testRun, 'errored');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE1,shouldFail(junit4.TestAnnotation),false,1,false,-1,shouldFail(junit4.TestAnnotation),,
%TESTS  1,shouldFail(junit4.TestAnnotation)
%ERROR  1,shouldFail(junit4.TestAnnotation)
%TRACES 
java.lang.RuntimeException
        at junit4.TestAnnotation.fail2(TestAnnotation.java:23)
        at junit4.TestAnnotation.fail(TestAnnotation.java:19)
        at junit4.TestAnnotation.shouldFail(TestAnnotation.java:15)
        at sun.reflect.NativeMethodAccessorImpl.invoke0(Native Method)
        at sun.reflect.NativeMethodAccessorImpl.invoke(NativeMethodAccessorImpl.java:62)
%TRACEE 
%TESTE  1,shouldFail(junit4.TestAnnotation)
%RUNTIME16`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(erroredSpy, testItem, sinon.match.any);
        const testMessage = erroredSpy.getCall(0).args[1] as TestMessage;
        assert.strictEqual(testMessage.location?.range.start.line, 8);
    });

    test("test diff with line separators", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.TestAnnotation#shouldFail2()', TestKind.JUnit5, new Range(8, 0, 10, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const failedSpy = sinon.spy(testRun, 'failed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE2,junit5.TestAnnotation,true,1,false,1,TestAnnotation,,[engine:junit-jupiter]/[class:junit5.TestAnnotation]
%TSTTREE3,shouldFail2(junit5.TestAnnotation),false,1,false,2,shouldFail2(),,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[method:shouldFail2()]
%TESTS  3,shouldFail2(junit5.TestAnnotation)

%FAILED 3,shouldFail2(junit5.TestAnnotation)
%EXPECTS
hello
world
%EXPECTE
%ACTUALS
hello

world
%ACTUALE

%TRACES
org.junit.ComparisonFailure: expected:<hello
[]world> but was:<hello
[
]world>
        at org.junit.Assert.assertEquals(Assert.java:117)
        at org.junit.Assert.assertEquals(Assert.java:146)
        at junit5.TestAnnotation.shouldFail2(TestAnnotation.java:15)

%TRACEE

%TESTE  3,shouldFail2(junit5.TestAnnotation)

%RUNTIME99`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(failedSpy, testItem, sinon.match.any);
        const testMessage = failedSpy.getCall(0).args[1] as TestMessage;
        assert.strictEqual(testMessage.actualOutput, 'hello\n\nworld');
        assert.strictEqual(testMessage.expectedOutput, 'hello\nworld');
        assert.strictEqual(testMessage.location?.range.start.line, 8);
    });

    // The following test also tests JUnit 5 test classes that contain two
    // methods with the same name but different signatures.
    test("test JUnit 5's display name", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.TestAnnotation#test()', TestKind.JUnit5, new Range(8, 0, 10, 0));
        const testItemWithParams = generateTestItem(testController, 'junit@junit5.TestAnnotation#test(int)', TestKind.JUnit5, new Range(14, 0, 16, 0));
        let testRunRequest = new TestRunRequest([testItem, testItemWithParams], []);
        let testRun = testController.createTestRun(testRunRequest);
        let testRunnerOutput = `%TESTC  1 v2
%TSTTREE2,junit5.TestAnnotation,true,2,false,1,TestAnnotation,,[engine:junit-jupiter]/[class:junit5.TestAnnotation]
%TSTTREE3,test(junit5.TestAnnotation),false,1,false,2,hi,,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[method:test()]
%TSTTREE4,test(junit5.TestAnnotation),true,0,false,2,hi_with_params,int,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[test-template:test(int)]
%TESTS  3,test(junit5.TestAnnotation)

%TESTE  3,test(junit5.TestAnnotation)
%TSTTREE5,test(junit5.TestAnnotation),false,1,true,4,[1] 1,int,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[test-template:test(int)]/[test-template-invocation:#1]
%TESTS  5,test(junit5.TestAnnotation)
%TESTE  5,test(junit5.TestAnnotation)
%RUNTIME86`;

        let runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem, testItemWithParams],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };
        let analyzer = new JUnitRunnerResultAnalyzer(runnerContext)
        // We need to stub this method to avoid issues with the TestController
        // not being set up in the non-test version of the utils file.
        sinon.stub(analyzer, "enlistDynamicMethodToTestMapping");
        analyzer.analyzeData(testRunnerOutput);

        assert.strictEqual(testItem.description, 'hi');
        assert.strictEqual(testItemWithParams.description, 'hi_with_params');

        // Remove the @DisplayName annotation
        testRunRequest = new TestRunRequest([testItem, testItemWithParams], []);
        testRun = testController.createTestRun(testRunRequest);
        testRunnerOutput = `%TESTC  1 v2
%TSTTREE2,junit5.TestAnnotation,true,2,false,1,TestAnnotation,,[engine:junit-jupiter]/[class:junit5.TestAnnotation]
%TSTTREE3,test(junit5.TestAnnotation),false,1,false,2,test(),,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[method:test()]
%TSTTREE4,test(junit5.TestAnnotation),true,0,false,2,test(int),int,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[test-template:test(int)]
%TESTS  3,test(junit5.TestAnnotation)

%TESTE  3,test(junit5.TestAnnotation)
%TSTTREE5,test(junit5.TestAnnotation),false,1,true,4,[1] 1,int,[engine:junit-jupiter]/[class:junit5.TestAnnotation]/[test-template:test(int)]/[test-template-invocation:#1]
%TESTS  5,test(junit5.TestAnnotation)
%TESTE  5,test(junit5.TestAnnotation)
%RUNTIME81`;

        runnerContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem, testItemWithParams],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        // We need to stub this method to avoid issues with the TestController
        // not being set up in the non-test version of the utils file.
        sinon.stub(analyzer, "enlistDynamicMethodToTestMapping");
        analyzer.analyzeData(testRunnerOutput);

        assert.strictEqual(testItem.description, '');
        assert.strictEqual(testItemWithParams.description, '');
    });

    test("test diff is not duplicated when failing assertion is extracted", () => {
        const range = new Range(9, 0, 11, 0);
        const testItem = generateTestItem(testController, 'junit@junit5.TestWithExtractedEqualityAssertion#test()', TestKind.JUnit5, range, undefined, 'TestWithExtractedEqualityAssertion.java');
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const failedSpy = sinon.spy(testRun, 'failed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE2,junit5.TestWithExtractedEqualityAssertion,true,1,false,1,TestWithExtractedEqualityAssertion,,[engine:junit-jupiter]/[class:junit5.TestWithExtractedEqualityAssertion]
%TSTTREE3,test(junit5.TestWithExtractedEqualityAssertion),false,1,false,2,test(),,[engine:junit-jupiter]/[class:junit5.TestWithExtractedEqualityAssertion]/[method:test()]
%TESTS  3,test(junit5.TestWithExtractedEqualityAssertion)
%FAILED 3,test(junit5.TestWithExtractedEqualityAssertion)
%EXPECTS
1
%EXPECTE
%ACTUALS
2
%ACTUALE
%TRACES
org.opentest4j.AssertionFailedError: expected: <1> but was: <2>
    at junit5.TestWithExtractedEqualityAssertion.extracted2(TestWithExtractedEqualityAssertion.java:18)
    at junit5.TestWithExtractedEqualityAssertion.extracted1(TestWithExtractedEqualityAssertion.java:14)
    at junit5.TestWithExtractedEqualityAssertion.test(TestWithExtractedEqualityAssertion.java:11)
%TRACEE
%TESTE  3,test(junit5.TestWithExtractedEqualityAssertion)
%RUNTIME55`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(failedSpy, testItem, sinon.match.any);

        const diffTestMessages = failedSpy.getCalls().map(call => call.args[1] as TestMessage).filter(v => v.actualOutput || v.expectedOutput);
        assert.strictEqual(diffTestMessages.length, 1, "not more than one diff-message");
        const testMessage = diffTestMessages[0];
        assert.strictEqual(testMessage.expectedOutput, '1');
        assert.strictEqual(testMessage.actualOutput, '2');
        assert.strictEqual(testMessage.location?.range.start.line, 10); // =11 - 1, (most precise info we get from the stack trace)
    });

    test("can handle test cases with more than 3 arguments", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.ParameterizedAnnotationTest#testMultiArguments(String, String, String)', TestKind.JUnit5, new Range(10, 0, 16, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const enqueuedSpy = sinon.spy(testRun, 'enqueued');
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  0 v2
%TSTTREE2,junit5.ParameterizedAnnotationTest,true,1,false,1,ParameterizedAnnotationTest,,[engine:junit-jupiter]/[class:junit5.ParameterizedAnnotationTest]
%TSTTREE3,testMultiArguments(junit5.ParameterizedAnnotationTest),true,0,false,2,testMultiArguments(String\\, String\\, String),java.lang.String\\, java.lang.String\\, java.lang.String,[engine:junit-jupiter]/[class:junit5.ParameterizedAnnotationTest]/[test-template:testMultiArguments(java.lang.String\\, java.lang.String\\, java.lang.String)]
%TSTTREE4,testMultiArguments(junit5.ParameterizedAnnotationTest),false,1,true,3,[1] a\\, b\\, c,java.lang.String\\, java.lang.String\\, java.lang.String,[engine:junit-jupiter]/[class:junit5.ParameterizedAnnotationTest]/[test-template:testMultiArguments(java.lang.String\\, java.lang.String\\, java.lang.String)]/[test-template-invocation:#1]
%TESTS  4,testMultiArguments(junit5.ParameterizedAnnotationTest)
%TESTE  4,testMultiArguments(junit5.ParameterizedAnnotationTest)
%RUNTIME162`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);

        // We need to stub this method to avoid issues with the TestController
        // not being set up in the non-test version of the utils file.
        const stub = sinon.stub(analyzer, "enlistDynamicMethodToTestMapping");
        const dummy = generateTestItem(testController, 'dummy', TestKind.JUnit5, new Range(10, 0, 16, 0));
        stub.returns(dummy);
        analyzer.analyzeData(testRunnerOutput);

        assert.strictEqual(enqueuedSpy.calledWith(testItem), false);
        sinon.assert.calledWith(enqueuedSpy, dummy);
        sinon.assert.calledWith(startedSpy, dummy);
        sinon.assert.calledWith(passedSpy, dummy);
    });

    test("reports JUnit 5 invocations with primitive and multidimensional object array parameters", () => {
        const sum = generateTestItem(testController, 'junit@ArrayTest#sum(double[])', TestKind.JUnit5);
        const objects = generateTestItem(testController, 'junit@ArrayTest#objects(String[][], int)', TestKind.JUnit5);
        const sumInvocation = testController.createTestItem('[engine:junit-jupiter]/[class:ArrayTest]/[test-template:sum(%5BD)]/[test-template-invocation:#1]', '[1]');
        const objectsInvocation = testController.createTestItem('[engine:junit-jupiter]/[class:ArrayTest]/[test-template:objects(%5B%5BLjava.lang.String;, int)]/[test-template-invocation:#1]', '[1]');
        sum.children.add(sumInvocation);
        objects.children.add(objectsInvocation);
        const testRun = testController.createTestRun(new TestRunRequest([sum, objects], []));
        const passedSpy = sinon.spy(testRun, 'passed');
        const analyzer = new JUnitRunnerResultAnalyzer({
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [sum, objects],
            testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        });

        analyzer.analyzeData(`%TESTC  0 v2
%TSTTREE2,ArrayTest,true,2,false,1,ArrayTest,,[engine:junit-jupiter]/[class:ArrayTest]
%TSTTREE3,objects(ArrayTest),true,0,false,2,objects(String[][]\\, int),[[Ljava.lang.String;\\, int,[engine:junit-jupiter]/[class:ArrayTest]/[test-template:objects(%5B%5BLjava.lang.String;\\, int)]
%TSTTREE4,sum(ArrayTest),true,0,false,2,sum(double[]),[D,[engine:junit-jupiter]/[class:ArrayTest]/[test-template:sum(%5BD)]
%TSTTREE5,objects(ArrayTest),false,1,true,3,[1] [[hi]]\\, 1,[[Ljava.lang.String;\\, int,[engine:junit-jupiter]/[class:ArrayTest]/[test-template:objects(%5B%5BLjava.lang.String;\\, int)]/[test-template-invocation:#1]
%TESTS  5,objects(ArrayTest)
%TESTE  5,objects(ArrayTest)
%TSTTREE6,sum(ArrayTest),false,1,true,4,[1] [1.0\\, 2.0],[D,[engine:junit-jupiter]/[class:ArrayTest]/[test-template:sum(%5BD)]/[test-template-invocation:#1]
%TESTS  6,sum(ArrayTest)
%TESTE  6,sum(ArrayTest)
%RUNTIME135`);

        sinon.assert.calledWith(passedSpy, sumInvocation, sinon.match.number);
        sinon.assert.calledWith(passedSpy, objectsInvocation, sinon.match.number);
    });

    test("can handle normal test method with multiple arguments", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.VertxTest#test(Vertx, VertxTestContext)', TestKind.JUnit5, new Range(10, 0, 16, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  1 v2
%TSTTREE2,junit5.VertxTest,true,1,false,1,VertxTest,,[engine:junit-jupiter]/[class:junit5.VertxTest]
%TSTTREE3,test(junit5.VertxTest),false,1,false,2,test(Vertx\\, VertxTestContext),io.vertx.core.Vertx\\, io.vertx.junit5.VertxTestContext,[engine:junit-jupiter]/[class:junit5.VertxTest]/[method:test(io.vertx.core.Vertx\\, io.vertx.junit5.VertxTestContext)]
%TESTS  3,test(junit5.VertxTest)

%TESTE  3,test(junit5.VertxTest)

%RUNTIME1066`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);

        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, testItem);
        sinon.assert.calledWith(passedSpy, testItem);
    });

    test("can handle @TestFactory cases", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.TestFactoryTest#testDynamicTest()', TestKind.JUnit5, new Range(10, 0, 16, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  0 v2
%TSTTREE2,junit5.TestFactoryTest,true,1,false,1,TestFactoryTest,,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]
%TSTTREE3,testDynamicTest(junit5.TestFactoryTest),true,0,false,2,testDynamicTest(),,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]/[test-factory:testDynamicTest()]
%TSTTREE4,testDynamicTest(junit5.TestFactoryTest),false,1,true,3,TestInput 1,,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]/[test-factory:testDynamicTest()]/[dynamic-test:#1]
%TESTS  4,testDynamicTest(junit5.TestFactoryTest)

%TESTE  4,testDynamicTest(junit5.TestFactoryTest)

%RUNTIME97`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);

        // We need to stub this method to avoid issues with the TestController
        // not being set up in the non-test version of the utils file.
        const stub = sinon.stub(analyzer, "enlistDynamicMethodToTestMapping");
        const dummy = generateTestItem(testController, 'dummy', TestKind.JUnit5, new Range(10, 0, 16, 0));
        stub.returns(dummy);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, dummy);
        sinon.assert.calledWith(passedSpy, dummy);
    });

    test("can handle DynamicContainer", () => {
        const testItem = generateTestItem(testController, 'junit@junit5.TestFactoryTest#testContainers()', TestKind.JUnit5, new Range(10, 0, 16, 0));
        const testRunRequest = new TestRunRequest([testItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');
        const testRunnerOutput = `%TESTC  0 v2
%TSTTREE2,junit5.TestFactoryTest,true,1,false,1,TestFactoryTest,,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]
%TSTTREE3,testContainers(junit5.TestFactoryTest),true,0,false,2,testContainers(),,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]/[test-factory:testContainers()]
%TSTTREE4,testContainers(junit5.TestFactoryTest),true,0,true,3,Container,,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]/[test-factory:testContainers()]/[dynamic-container:#1]
%TSTTREE5,testContainers(junit5.TestFactoryTest),false,1,true,4,Test,,[engine:junit-jupiter]/[class:junit5.TestFactoryTest]/[test-factory:testContainers()]/[dynamic-container:#1]/[dynamic-test:#1]
%TESTS  5,testContainers(junit5.TestFactoryTest)

%TESTE  5,testContainers(junit5.TestFactoryTest)

%RUNTIME103`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [testItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);

        // We need to stub this method to avoid issues with the TestController
        // not being set up in the non-test version of the utils file.
        const stub = sinon.stub(analyzer, "enlistDynamicMethodToTestMapping");
        const dummy = generateTestItem(testController, 'dummy', TestKind.JUnit5, new Range(10, 0, 16, 0));
        stub.returns(dummy);
        analyzer.analyzeData(testRunnerOutput);

        sinon.assert.calledWith(startedSpy, dummy);
        sinon.assert.calledWith(passedSpy, dummy);
    });

    test("test JUnit 5 @Suite class passed result", () => {
        // Create a class-level test item for the Suite class
        const suiteItem = testController.createTestItem('junit@junit5.suite.MyTestSuite', 'MyTestSuite', Uri.file('/mock/test/MyTestSuite.java'));
        suiteItem.range = new Range(0, 0, 5, 0);
        dataCache.set(suiteItem, {
            jdtHandler: '',
            fullName: 'junit5.suite.MyTestSuite',
            projectName: 'junit',
            testLevel: TestLevel.Class,
            testKind: TestKind.JUnit5,
        });

        // Pre-create child items under the suite so that triggeredTestsMapping
        // can find them and the global createTestItem is never called.
        const classItem = testController.createTestItem('junit@junit5.AppTest', 'AppTest', Uri.file('/mock/test/AppTest.java'));
        classItem.range = new Range(0, 0, 10, 0);
        dataCache.set(classItem, {
            jdtHandler: '',
            fullName: 'junit5.AppTest',
            projectName: 'junit',
            testLevel: TestLevel.Class,
            testKind: TestKind.JUnit5,
        });

        const methodItem = generateTestItem(testController, 'junit@junit5.AppTest#testGetGreeting()', TestKind.JUnit5);
        classItem.children.replace([methodItem]);
        suiteItem.children.replace([classItem]);

        const testRunRequest = new TestRunRequest([suiteItem], []);
        const testRun = testController.createTestRun(testRunRequest);
        const enqueuedSpy = sinon.spy(testRun, 'enqueued');
        const startedSpy = sinon.spy(testRun, 'started');
        const passedSpy = sinon.spy(testRun, 'passed');

        // This is the output format when running a @Suite class with junit-platform-suite engine.
        // The suite container uses [engine:junit-platform-suite]/[suite:...] format.
        // Child tests use [engine:junit-platform-suite]/[suite:...]/[engine:junit-jupiter]/[class:...]/[method:...].
        // The protocol nests %TESTS/%TESTE for suite → class → method.
        const testRunnerOutput = `%TESTC  2 v2
%TSTTREE1,junit5.suite.MyTestSuite,true,1,false,-1,MyTestSuite,,[engine:junit-platform-suite]/[suite:junit5.suite.MyTestSuite]
%TSTTREE2,junit5.AppTest,true,1,false,1,AppTest,,[engine:junit-platform-suite]/[suite:junit5.suite.MyTestSuite]/[engine:junit-jupiter]/[class:junit5.AppTest]
%TSTTREE3,testGetGreeting(junit5.AppTest),false,1,false,2,testGetGreeting(),,[engine:junit-platform-suite]/[suite:junit5.suite.MyTestSuite]/[engine:junit-jupiter]/[class:junit5.AppTest]/[method:testGetGreeting()]
%TESTS  1,junit5.suite.MyTestSuite
%TESTS  2,junit5.AppTest
%TESTS  3,testGetGreeting(junit5.AppTest)
%TESTE  3,testGetGreeting(junit5.AppTest)
%TESTE  2,junit5.AppTest
%TESTE  1,junit5.suite.MyTestSuite
%RUNTIME15`;

        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [suiteItem],
            testRun: testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        assert.strictEqual(enqueuedSpy.calledWith(suiteItem), false);
        assert.strictEqual(enqueuedSpy.calledWith(classItem), false);
        sinon.assert.calledWith(enqueuedSpy, methodItem);
        assert.strictEqual(startedSpy.calledWith(suiteItem), false);
        assert.strictEqual(passedSpy.calledWith(suiteItem), false);
        assert.strictEqual(startedSpy.calledWith(classItem), false);
        assert.strictEqual(passedSpy.calledWith(classItem), false);
        sinon.assert.calledWith(startedSpy, methodItem);
        sinon.assert.calledWith(passedSpy, methodItem, sinon.match.number);
    });

    test("reports an assumption-aborted suite when it has no test cases", () => {
        const suiteItem = testController.createTestItem(
            'junit@junit5.AbortedSuite',
            'AbortedSuite',
            Uri.file('/mock/test/AbortedSuite.java'),
        );
        dataCache.set(suiteItem, {
            jdtHandler: '',
            fullName: 'junit5.AbortedSuite',
            projectName: 'junit',
            testLevel: TestLevel.Class,
            testKind: TestKind.JUnit5,
        });

        const testRun = testController.createTestRun(new TestRunRequest([suiteItem], []));
        const enqueuedSpy = sinon.spy(testRun, 'enqueued');
        const startedSpy = sinon.spy(testRun, 'started');
        const skippedSpy = sinon.spy(testRun, 'skipped');
        const testRunnerOutput = `%TESTC  0 v2
%TSTTREE1,junit5.AbortedSuite,true,0,false,-1,AbortedSuite,,[engine:junit-jupiter]/[class:junit5.AbortedSuite]
%TESTS  1,junit5.AbortedSuite
%FAILED 1,@AssumptionFailure: junit5.AbortedSuite
%TRACES
org.opentest4j.TestAbortedException: aborted
%TRACEE
%TESTE  1,@AssumptionFailure: junit5.AbortedSuite
%RUNTIME10`;
        const runnerContext: IRunTestContext = {
            isDebug: false,
            kind: TestKind.JUnit5,
            projectName: 'junit',
            testItems: [suiteItem],
            testRun,
            workspaceFolder: workspace.workspaceFolders?.[0]!,
        };

        const analyzer = new JUnitRunnerResultAnalyzer(runnerContext);
        analyzer.analyzeData(testRunnerOutput);

        assert.strictEqual(enqueuedSpy.calledWith(suiteItem), false);
        assert.strictEqual(startedSpy.calledWith(suiteItem), false);
        sinon.assert.calledOnceWithExactly(skippedSpy, suiteItem);
    });

});
