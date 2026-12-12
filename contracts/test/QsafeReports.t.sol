// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QsafeBase} from "./QsafeBase.sol";
import {QsafeReports} from "../src/QsafeReports.sol";

/// Refuses ETH: proves a reporter that cannot receive does not block anyone else.
contract Refuser {
    function file(QsafeReports q, address spender) external payable returns (uint256) {
        return q.report{value: msg.value}(spender, keccak256("x"), "");
    }

    function pull(QsafeReports q) external {
        q.withdraw();
    }

    receive() external payable {
        revert("no");
    }
}

/// Re-enters withdraw() from its receive hook.
contract Reenterer {
    QsafeReports public q;
    uint256 public hits;

    constructor(QsafeReports q_) {
        q = q_;
    }

    function file(address spender) external payable returns (uint256) {
        return q.report{value: msg.value}(spender, keccak256("y"), "");
    }

    function pull() external {
        q.withdraw();
    }

    receive() external payable {
        hits++;
        if (hits < 3) {
            try q.withdraw() {} catch {}
        }
    }
}

contract QsafeReportsTest is QsafeBase {
    // ------------------------------------------------------------ deploy

    function test_constructorRejectsBadParams() public {
        address[] memory one = new address[](1);
        one[0] = f1;
        vm.expectRevert(QsafeReports.BadParams.selector);
        new QsafeReports(BOND, STAKE, one);
        address[] memory dup = new address[](2);
        dup[0] = f1;
        dup[1] = f1;
        vm.expectRevert(QsafeReports.BadParams.selector);
        new QsafeReports(BOND, STAKE, dup);
        address[] memory two = new address[](2);
        two[0] = f1;
        two[1] = f2;
        vm.expectRevert(QsafeReports.BadParams.selector);
        new QsafeReports(0, STAKE, two);
        vm.expectRevert(QsafeReports.BadParams.selector);
        new QsafeReports(BOND, 0, two);
        address[] memory zero = new address[](2);
        zero[0] = f1;
        vm.expectRevert(QsafeReports.BadParams.selector);
        new QsafeReports(BOND, STAKE, zero);
    }

    function test_paramsAndFounders() public view {
        assertEq(q.BOND(), BOND);
        assertEq(q.REVIEWER_STAKE(), STAKE);
        assertEq(q.MIN_QUORUM(), 2);
        assertEq(q.activeReviewerCount(), 3);
        assertEq(q.currentQuorum(), 2);
        assertEq(q.reviewerCount(), 3);
        assertEq(q.memberCount(), 3);
        assertTrue(q.isActiveReviewer(f1));
        assertEq(address(q).balance, 3 * STAKE);
    }

    /// No owner, admin or pause entry points exist.
    function test_noAdminFunctions() public {
        bytes4[5] memory sels = [bytes4(keccak256("owner()")), bytes4(keccak256("pause()")), bytes4(keccak256("transferOwnership(address)")), bytes4(keccak256("upgradeTo(address)")), bytes4(keccak256("setBond(uint256)"))];
        for (uint256 i; i < sels.length; i++) {
            (bool ok,) = address(q).call(abi.encodeWithSelector(sels[i]));
            assertFalse(ok);
        }
    }

    /// On Robinhood Chain block.number is the L1 number, so the runtime code must never read it (opcode NUMBER, 0x43).
    function test_runtimeNeverReadsBlockNumber() public view {
        bytes memory code = address(q).code;
        for (uint256 i; i < code.length; i++) {
            uint8 op = uint8(code[i]);
            if (op == 0xfe) break; // INVALID marks the end of the code before any data
            if (op >= 0x60 && op <= 0x7f) {
                i += op - 0x5f; // skip PUSH data
                continue;
            }
            assertTrue(op != 0x43, "NUMBER opcode found");
        }
    }

    // ------------------------------------------------------------ report

    function test_reportStoresAndCounts() public {
        uint256 id = _report();
        QsafeReports.Report memory r = q.getReport(id);
        assertEq(r.spender, spender);
        assertEq(r.reporter, reporter);
        assertEq(r.evidenceTx, EVIDENCE);
        assertEq(uint8(r.status), uint8(QsafeReports.Status.Open));
        assertEq(r.filedAt, block.timestamp);
        QsafeReports.SpenderSummary memory s = q.spenderSummary(spender);
        assertEq(s.total, 1);
        assertEq(s.open, 1);
        assertEq(q.totalBonds(), BOND);
    }

    function test_reportRefusals() public {
        vm.startPrank(reporter);
        vm.expectRevert(QsafeReports.WrongValue.selector);
        q.report{value: BOND - 1}(spender, EVIDENCE, "");
        vm.expectRevert(QsafeReports.ZeroSpender.selector);
        q.report{value: BOND}(address(0), EVIDENCE, "");
        vm.expectRevert(QsafeReports.ZeroEvidence.selector);
        q.report{value: BOND}(spender, bytes32(0), "");
        vm.expectRevert(QsafeReports.NoteTooLong.selector);
        q.report{value: BOND}(spender, EVIDENCE, string(new bytes(281)));
        vm.stopPrank();
        assertEq(q.previewReport(BOND - 1, address(0), bytes32(0)), 1 | 2 | 4);
        assertEq(q.previewReport(BOND, spender, EVIDENCE), 0);
    }

    /// Many reports per spender: nobody can occupy a "slot" and block a real report.
    function test_manyReportsPerSpenderNoSquatting() public {
        _report();
        vm.prank(outsider);
        q.report{value: BOND}(spender, EVIDENCE, "same evidence, second reporter");
        _report();
        assertEq(q.spenderSummary(spender).total, 3);
        uint256[] memory ids = q.reportIdsOf(spender, 0, 10);
        assertEq(ids.length, 3);
        assertEq(ids[2], 2);
        assertEq(q.reportIdsOf(spender, 1, 1)[0], 1);
        assertEq(q.reportIdsOf(spender, 5, 1).length, 0);
    }

    // ------------------------------------------------------------ dispute

    function test_disputeWindowAndRules() public {
        uint256 id = _report();
        vm.prank(reporter);
        vm.expectRevert(QsafeReports.SelfDispute.selector);
        q.dispute{value: BOND}(id, "");
        vm.prank(disputer);
        vm.expectRevert(QsafeReports.WrongValue.selector);
        q.dispute{value: 1}(id, "");
        _dispute(id);
        vm.prank(outsider);
        vm.expectRevert(QsafeReports.AlreadyDisputed.selector);
        q.dispute{value: BOND}(id, "");
        assertEq(q.totalBonds(), 2 * BOND);

        uint256 id2 = _report();
        vm.warp(block.timestamp + 72 hours);
        assertEq(q.previewDispute(disputer, BOND, id2), q.R_WINDOW_CLOSED());
        vm.prank(disputer);
        vm.expectRevert(QsafeReports.DisputeWindowClosed.selector);
        q.dispute{value: BOND}(id2, "");
        vm.expectRevert(QsafeReports.UnknownReport.selector);
        q.dispute{value: BOND}(99, "");
    }

    // ------------------------------------------------------------ vote / resolve

    function test_voteRules() public {
        uint256 id = _report();
        vm.prank(outsider);
        vm.expectRevert(QsafeReports.NotActiveReviewer.selector);
        q.vote(id, true);
        vm.prank(f1);
        q.vote(id, true);
        vm.prank(f1);
        vm.expectRevert(QsafeReports.AlreadyVoted.selector);
        q.vote(id, false);
        assertEq(q.previewVote(f1, id), q.R_ALREADY_VOTED());
        assertEq(q.previewVote(f2, id), 0);
    }

    function test_reviewerWhoIsPartyCannotVote() public {
        vm.prank(f1);
        uint256 id = q.report{value: BOND}(spender, EVIDENCE, "");
        vm.prank(f1);
        vm.expectRevert(QsafeReports.PartyCannotVote.selector);
        q.vote(id, true);
        vm.prank(f2);
        q.dispute{value: BOND}(id, "");
        vm.prank(f2);
        vm.expectRevert(QsafeReports.PartyCannotVote.selector);
        q.vote(id, false);
    }

    function test_resolveNeedsWaitAndQuorum() public {
        uint256 id = _report();
        _votes(id, true);
        vm.expectRevert(QsafeReports.TooEarly.selector);
        q.resolve(id);
        assertEq(q.previewResolve(id), q.R_TOO_EARLY());
        vm.warp(block.timestamp + 72 hours);
        assertEq(q.previewResolve(id), 0);

        uint256 id2 = _report();
        vm.prank(f1);
        q.vote(id2, true);
        vm.warp(block.timestamp + 72 hours);
        vm.expectRevert(QsafeReports.NoQuorum.selector);
        q.resolve(id2);
    }

    function test_upheldWithDisputePaysReporterBothBonds() public {
        uint256 id = _report();
        _dispute(id);
        _votes(id, true);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        assertEq(uint8(q.getReport(id).status), uint8(QsafeReports.Status.Upheld));
        assertEq(q.credit(reporter), 2 * BOND);
        assertEq(q.credit(disputer), 0);
        uint256 before = reporter.balance;
        vm.prank(reporter);
        q.withdraw();
        assertEq(reporter.balance, before + 2 * BOND);
        QsafeReports.SpenderSummary memory s = q.spenderSummary(spender);
        assertEq(s.open, 0);
        assertEq(s.upheld, 1);
    }

    function test_rejectedWithDisputePaysDisputer() public {
        uint256 id = _report();
        _dispute(id);
        _votes(id, false);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        assertEq(q.credit(disputer), 2 * BOND);
        assertEq(q.credit(reporter), 0);
        assertEq(q.spenderSummary(spender).rejected, 1);
    }

    function test_rejectedWithoutDisputeBurnsBond() public {
        uint256 id = _report();
        _votes(id, false);
        vm.warp(block.timestamp + 72 hours);
        uint256 burnBefore = q.BURN().balance;
        q.resolve(id);
        assertEq(q.BURN().balance, burnBefore + BOND);
        assertEq(q.totalBurned(), BOND);
        // Nobody on the team or among reviewers was credited.
        assertEq(q.credit(f1) + q.credit(f2) + q.credit(f3), 0);
    }

    function test_upheldWithoutDisputeRefundsReporter() public {
        uint256 id = _report();
        _votes(id, true);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        assertEq(q.credit(reporter), BOND);
    }

    function test_doubleResolveReverts() public {
        uint256 id = _report();
        _votes(id, true);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        vm.expectRevert(QsafeReports.NotOpen.selector);
        q.resolve(id);
        vm.expectRevert(QsafeReports.NotOpen.selector);
        q.expire(id);
        vm.prank(f3);
        vm.expectRevert(QsafeReports.NotOpen.selector);
        q.vote(id, false);
    }

    function test_splitVotesDoNotResolve() public {
        uint256 id = _report();
        vm.prank(f1);
        q.vote(id, true);
        vm.prank(f2);
        q.vote(id, false);
        vm.warp(block.timestamp + 72 hours);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Open));
        vm.prank(f3);
        q.vote(id, true);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Upheld));
    }

    function test_expireRefundsBothSides() public {
        uint256 id = _report();
        _dispute(id);
        vm.warp(block.timestamp + 30 days - 1);
        vm.expectRevert(QsafeReports.NotExpirable.selector);
        q.expire(id);
        vm.warp(block.timestamp + 1);
        vm.prank(outsider);
        q.expire(id);
        assertEq(q.credit(reporter), BOND);
        assertEq(q.credit(disputer), BOND);
        assertEq(q.totalBonds(), 0);
        assertEq(q.spenderSummary(spender).expired, 1);
    }

    // ------------------------------------------------------------ reviewers

    function test_candidateAdmittedByQuorumThenWaits() public {
        vm.prank(outsider);
        q.stake{value: STAKE}();
        (QsafeReports.Role role,,,,,) = q.reviewers(outsider);
        assertEq(uint8(role), uint8(QsafeReports.Role.Candidate));
        vm.prank(outsider);
        vm.expectRevert(QsafeReports.NotActiveReviewer.selector);
        q.voteAdmit(outsider);
        vm.prank(f1);
        q.voteAdmit(outsider);
        vm.prank(f1);
        vm.expectRevert(QsafeReports.AlreadyVoted.selector);
        q.voteAdmit(outsider);
        vm.prank(f2);
        q.voteAdmit(outsider);
        (role,,,,,) = q.reviewers(outsider);
        assertEq(uint8(role), uint8(QsafeReports.Role.Member));
        assertFalse(q.isActiveReviewer(outsider));
        vm.warp(block.timestamp + 72 hours);
        assertTrue(q.isActiveReviewer(outsider));
        assertEq(q.memberCount(), 4);
    }

    function test_candidateCanWithdrawApplication() public {
        vm.prank(outsider);
        q.stake{value: STAKE}();
        vm.prank(outsider);
        q.withdrawApplication();
        assertEq(q.credit(outsider), STAKE);
        // Re-applying starts from zero votes.
        vm.prank(f1);
        vm.expectRevert(QsafeReports.WrongRole.selector);
        q.voteAdmit(outsider);
    }

    function test_removeAndLeaveReturnStakeAfterDelay() public {
        vm.prank(f1);
        vm.expectRevert(QsafeReports.PartyCannotVote.selector);
        q.voteRemove(f1);
        vm.prank(f1);
        q.voteRemove(f3);
        vm.prank(f2);
        q.voteRemove(f3);
        assertFalse(q.isActiveReviewer(f3));
        assertEq(q.memberCount(), 2);
        vm.expectRevert(QsafeReports.TooEarly.selector);
        q.finishExit(f3);
        vm.warp(block.timestamp + 7 days);
        q.finishExit(f3);
        assertEq(q.credit(f3), STAKE);

        vm.prank(f2);
        q.leave();
        vm.warp(block.timestamp + 7 days);
        q.finishExit(f2);
        assertEq(q.credit(f2), STAKE);
        assertEq(q.totalStakes(), STAKE);
    }

    function test_founderMustStakeBeforeVoting() public {
        address[] memory founders = new address[](2);
        founders[0] = f1;
        founders[1] = f2;
        QsafeReports q2 = new QsafeReports(BOND, STAKE, founders);
        vm.prank(reporter);
        uint256 id = q2.report{value: BOND}(spender, EVIDENCE, "");
        vm.prank(f1);
        vm.expectRevert(QsafeReports.NotActiveReviewer.selector);
        q2.vote(id, true);
        vm.prank(f1);
        vm.expectRevert(QsafeReports.WrongValue.selector);
        q2.stake{value: 1}();
        vm.prank(f1);
        q2.stake{value: STAKE}();
        vm.prank(f1);
        vm.expectRevert(QsafeReports.WrongRole.selector);
        q2.stake{value: STAKE}();
    }

    // ------------------------------------------------------------ hostile

    function test_refusingReceiverOnlyHurtsItself() public {
        Refuser bad = new Refuser();
        vm.deal(address(bad), 1 ether);
        uint256 id = bad.file{value: BOND}(q, spender);
        _votes(id, true);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id); // resolve never pushes ETH to the reporter
        vm.expectRevert(QsafeReports.TransferFailed.selector);
        bad.pull(q);
        assertEq(q.credit(address(bad)), BOND);
    }

    function test_reentrantWithdrawGetsOnlyItsCredit() public {
        Reenterer r = new Reenterer(q);
        vm.deal(address(r), 1 ether);
        uint256 id = r.file{value: BOND}(spender);
        _votes(id, true);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        uint256 qBefore = address(q).balance;
        r.pull();
        assertEq(address(q).balance, qBefore - BOND);
        assertEq(q.credit(address(r)), 0);
        assertEq(address(q).balance, _held());
    }

    function test_withdrawNothingReverts() public {
        vm.prank(outsider);
        vm.expectRevert(QsafeReports.NothingToWithdraw.selector);
        q.withdraw();
    }

    function test_plainEthTransferIsRefused() public {
        vm.prank(outsider);
        (bool ok,) = address(q).call{value: 1 ether}("");
        assertFalse(ok);
    }

    // ------------------------------------------------------------ fuzz

    function testFuzz_reportBondExact(uint256 value) public {
        value = bound(value, 0, 1 ether);
        vm.prank(reporter);
        if (value != BOND) {
            vm.expectRevert(QsafeReports.WrongValue.selector);
            q.report{value: value}(spender, EVIDENCE, "");
        } else {
            q.report{value: value}(spender, EVIDENCE, "");
            assertEq(q.totalBonds(), BOND);
        }
    }

    function testFuzz_fullCycleConservesEth(bool disputed, bool uphold, uint8 waitHours) public {
        uint256 id = _report();
        if (disputed) _dispute(id);
        _votes(id, uphold);
        vm.warp(block.timestamp + uint256(waitHours) * 1 hours);
        if (uint256(waitHours) * 1 hours < 72 hours) {
            vm.expectRevert(QsafeReports.TooEarly.selector);
            q.resolve(id);
            vm.warp(block.timestamp + 72 hours);
        }
        q.resolve(id);
        assertEq(address(q).balance, _held());
        uint256 paid = q.credit(reporter) + q.credit(disputer) + q.totalBurned();
        assertEq(paid, disputed ? 2 * BOND : BOND);
    }

    function testFuzz_previewMatchesResolve(uint8 ups, uint8 downs, uint32 dt) public {
        uint256 id = _report();
        address[3] memory fs = [f1, f2, f3];
        ups = uint8(bound(ups, 0, 3));
        downs = uint8(bound(downs, 0, 3 - ups));
        for (uint256 i; i < ups; i++) {
            vm.prank(fs[i]);
            q.vote(id, true);
        }
        for (uint256 i; i < downs; i++) {
            vm.prank(fs[ups + i]);
            q.vote(id, false);
        }
        vm.warp(block.timestamp + dt);
        uint256 reasons = q.previewResolve(id);
        if (reasons == 0) {
            q.resolve(id);
        } else {
            vm.expectRevert();
            q.resolve(id);
        }
    }
}
