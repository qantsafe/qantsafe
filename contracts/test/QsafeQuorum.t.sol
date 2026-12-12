// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QsafeBase} from "./QsafeBase.sol";
import {QsafeReports} from "../src/QsafeReports.sol";

/// Majority-of-active quorum with a snapshot per vote: threshold and electorate are fixed when a vote opens.
contract QsafeQuorumTest is QsafeBase {
    address[] internal members;
    address internal o1 = makeAddr("outside1");
    address internal o2 = makeAddr("outside2");
    address internal o3 = makeAddr("outside3");
    address internal o4 = makeAddr("outside4");

    function setUp() public override {
        super.setUp();
        members.push(f1);
        members.push(f2);
        members.push(f3);
        vm.deal(o1, 1 ether);
        vm.deal(o2, 1 ether);
        vm.deal(o3, 1 ether);
        vm.deal(o4, 1 ether);
    }

    function _role(address a) internal view returns (QsafeReports.Role role) {
        (role,,,,,) = q.reviewers(a);
    }

    /// Stakes `c`, then active members vote until it is admitted; waits for activation.
    function _admit(address c) internal {
        vm.prank(c);
        q.stake{value: STAKE}();
        for (uint256 i; i < members.length && _role(c) == QsafeReports.Role.Candidate; i++) {
            vm.prank(members[i]);
            q.voteAdmit(c);
        }
        assertEq(uint8(_role(c)), uint8(QsafeReports.Role.Member));
        vm.warp(block.timestamp + 72 hours);
        members.push(c);
    }

    function _vote(address who, uint256 id, bool up) internal {
        vm.prank(who);
        q.vote(id, up);
    }

    // ------------------------------------------------------------ the rule

    function test_quorumOfIsMajorityWithFloorOfTwo() public view {
        uint8[9] memory want = [2, 2, 2, 2, 3, 3, 4, 4, 5];
        for (uint256 n; n < want.length; n++) assertEq(q.quorumOf(n), want[n]);
    }

    function test_threeFoundersNeedTwo() public {
        assertEq(q.activeReviewerCount(), 3);
        uint256 id = _report();
        assertEq(q.activeAtFiling(id), 3);
        assertEq(q.quorumFor(id), 2);
        _vote(f1, id, true);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Open));
        _vote(f2, id, true);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Upheld));
    }

    function test_fourActiveNeedThree() public {
        _admit(o1);
        assertEq(q.activeReviewerCount(), 4);
        assertEq(q.currentQuorum(), 3);
        uint256 id = _report();
        assertEq(q.quorumFor(id), 3);
        _vote(f1, id, false);
        _vote(f2, id, false);
        vm.warp(block.timestamp + 72 hours);
        assertEq(q.previewResolve(id), q.R_NO_QUORUM());
        vm.expectRevert(QsafeReports.NoQuorum.selector);
        q.resolve(id);
        _vote(o1, id, false);
        q.resolve(id);
        assertEq(uint8(q.getReport(id).status), uint8(QsafeReports.Status.Rejected));
    }

    function test_fiveActiveNeedThree() public {
        _admit(o1);
        _admit(o2); // opened at n = 4, so it took 3 admission votes
        assertEq(q.activeReviewerCount(), 5);
        uint256 id = _report();
        assertEq(q.quorumFor(id), 3);
        _vote(f1, id, true);
        _vote(f2, id, true);
        _vote(o1, id, false);
        _vote(o2, id, false);
        vm.warp(block.timestamp + 72 hours);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Open)); // 2 : 2, nobody has 3
        _vote(f3, id, true);
        q.resolve(id);
        assertEq(uint8(q.getReport(id).status), uint8(QsafeReports.Status.Upheld));
    }

    function test_admissionAtFourActiveTakesThreeVotes() public {
        _admit(o1);
        vm.prank(o2);
        q.stake{value: STAKE}();
        assertEq(q.admitQuorum(o2), 3);
        vm.prank(f1);
        q.voteAdmit(o2);
        vm.prank(f2);
        q.voteAdmit(o2);
        assertEq(uint8(_role(o2)), uint8(QsafeReports.Role.Candidate));
        vm.prank(o1);
        q.voteAdmit(o2);
        assertEq(uint8(_role(o2)), uint8(QsafeReports.Role.Member));
    }

    // ------------------------------------------------------------ snapshot of a report

    function test_reviewerAddedMidVoteChangesNothing() public {
        uint256 id = _report(); // n = 3, quorum 2
        _admit(o1); // active 72 h later, while the report is open
        assertEq(q.activeReviewerCount(), 4);
        assertEq(q.quorumFor(id), 2);
        assertFalse(q.canVoteOn(o1, id));
        assertEq(q.previewVote(o1, id), q.R_NOT_IN_SNAPSHOT());
        vm.prank(o1);
        vm.expectRevert(QsafeReports.NotInSnapshot.selector);
        q.vote(id, false);
        _vote(f1, id, true);
        _vote(f2, id, true);
        q.resolve(id);
        assertEq(uint8(q.getReport(id).status), uint8(QsafeReports.Status.Upheld));
        // A report filed now gets the new count.
        uint256 id2 = _report();
        assertEq(q.quorumFor(id2), 3);
        assertTrue(q.canVoteOn(o1, id2));
    }

    function test_removalMidVoteKeepsThresholdAndCastVotes() public {
        _admit(o1);
        _admit(o2);
        uint256 id = _report(); // n = 5, quorum 3
        _vote(o2, id, true);
        // o2 is removed after voting (3 of the other 4 vote; the removal round snapshots n = 5).
        assertEq(q.removeQuorum(o2), 3);
        vm.prank(f1);
        q.voteRemove(o2);
        vm.prank(f2);
        q.voteRemove(o2);
        vm.prank(f3);
        q.voteRemove(o2);
        assertEq(uint8(_role(o2)), uint8(QsafeReports.Role.Leaving));
        assertEq(q.activeReviewerCount(), 4);
        // Threshold unchanged, o2's vote still counts.
        assertEq(q.quorumFor(id), 3);
        assertEq(q.getReport(id).upholdVotes, 1);
        // o1 leaves before voting: cannot vote any more.
        vm.prank(o1);
        q.leave();
        vm.prank(o1);
        vm.expectRevert(QsafeReports.NotActiveReviewer.selector);
        q.vote(id, true);
        assertEq(q.previewVote(o1, id), q.R_NOT_REVIEWER());
        _vote(f1, id, true);
        vm.warp(block.timestamp + 72 hours);
        assertEq(uint8(q.outcomeOf(id)), uint8(QsafeReports.Status.Open)); // 2 of 3 needed
        _vote(f2, id, true);
        q.resolve(id);
        assertEq(uint8(q.getReport(id).status), uint8(QsafeReports.Status.Upheld));
    }

    function test_rejoinedReviewerCannotVoteOnOlderReport() public {
        _admit(o1);
        uint256 id = _report(); // o1 is in the snapshot
        vm.prank(o1);
        q.leave();
        vm.warp(block.timestamp + 7 days);
        q.finishExit(o1);
        members.pop();
        _admit(o1); // back with a newer activation number
        assertTrue(q.isActiveReviewer(o1));
        assertFalse(q.canVoteOn(o1, id));
        vm.prank(o1);
        vm.expectRevert(QsafeReports.NotInSnapshot.selector);
        q.vote(id, true);
    }

    function test_fewerThanTwoActiveAtFilingOnlyExpires() public {
        address[] memory founders = new address[](3);
        founders[0] = f1;
        founders[1] = f2;
        founders[2] = f3;
        QsafeReports q2 = new QsafeReports(BOND, STAKE, founders);
        vm.prank(f1);
        q2.stake{value: STAKE}(); // one active reviewer
        vm.prank(reporter);
        uint256 id = q2.report{value: BOND}(spender, EVIDENCE, "");
        assertEq(q2.activeAtFiling(id), 1);
        assertEq(q2.quorumFor(id), 2);
        // Founders who stake after the filing are not in this report's electorate (same block included).
        vm.prank(f2);
        q2.stake{value: STAKE}();
        vm.prank(f3);
        q2.stake{value: STAKE}();
        vm.prank(f2);
        vm.expectRevert(QsafeReports.NotInSnapshot.selector);
        q2.vote(id, true);
        vm.prank(f1);
        q2.vote(id, true);
        vm.warp(block.timestamp + 72 hours);
        vm.expectRevert(QsafeReports.NoQuorum.selector);
        q2.resolve(id);
        vm.warp(block.timestamp + 30 days);
        q2.expire(id);
        assertEq(q2.credit(reporter), BOND);
        // The next report sees all three.
        vm.prank(reporter);
        uint256 id2 = q2.report{value: BOND}(spender, EVIDENCE, "");
        assertEq(q2.activeAtFiling(id2), 3);
        assertEq(q2.quorumFor(id2), 2);
    }

    function test_noReviewerAtFiling() public {
        address[] memory founders = new address[](2);
        founders[0] = f1;
        founders[1] = f2;
        QsafeReports q2 = new QsafeReports(BOND, STAKE, founders);
        vm.prank(reporter);
        uint256 id = q2.report{value: BOND}(spender, EVIDENCE, "");
        assertEq(q2.activeAtFiling(id), 0);
        assertEq(q2.quorumFor(id), 2);
        assertEq(q2.activeReviewerCount(), 0);
    }

    // ------------------------------------------------------------ membership votes

    function test_targetCannotDecideOwnRemoval() public {
        vm.prank(f3);
        vm.expectRevert(QsafeReports.PartyCannotVote.selector);
        q.voteRemove(f3);
        // With two active reviewers a removal cannot pass: quorum 2, the target cannot vote.
        address[] memory founders = new address[](2);
        founders[0] = f1;
        founders[1] = f2;
        QsafeReports q2 = new QsafeReports(BOND, STAKE, founders);
        vm.prank(f1);
        q2.stake{value: STAKE}();
        vm.prank(f2);
        q2.stake{value: STAKE}();
        vm.prank(f1);
        q2.voteRemove(f2);
        vm.prank(f1);
        vm.expectRevert(QsafeReports.AlreadyVoted.selector);
        q2.voteRemove(f2);
        vm.prank(f2);
        vm.expectRevert(QsafeReports.PartyCannotVote.selector);
        q2.voteRemove(f2);
        assertTrue(q2.isActiveReviewer(f2));
    }

    function test_admissionThresholdFixedWhenMembersLeaveMidVote() public {
        _admit(o1); // 4 active
        vm.prank(o2);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o2); // round opens at n = 4: quorum 3
        vm.prank(o1);
        q.leave(); // 3 active now; a new round would need 2
        vm.prank(o1);
        vm.expectRevert(QsafeReports.NotActiveReviewer.selector);
        q.voteAdmit(o2);
        vm.prank(f2);
        q.voteAdmit(o2);
        assertEq(uint8(_role(o2)), uint8(QsafeReports.Role.Candidate));
        vm.prank(f3);
        q.voteAdmit(o2);
        assertEq(uint8(_role(o2)), uint8(QsafeReports.Role.Member));
    }

    function test_reviewerActivatedMidAdmissionCannotVoteInIt() public {
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1);
        vm.prank(f2);
        q.voteAdmit(o1); // o1 admitted, active in 72 h
        vm.prank(o2);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o2); // round opens at n = 3
        vm.warp(block.timestamp + 72 hours);
        assertTrue(q.isActiveReviewer(o1));
        vm.prank(o1);
        vm.expectRevert(QsafeReports.NotInSnapshot.selector);
        q.voteAdmit(o2);
    }

    function test_membershipRoundStartsAgainAfterWindow() public {
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1);
        vm.warp(block.timestamp + 30 days);
        vm.prank(f2);
        q.voteAdmit(o1); // new round: f1's old vote no longer counts
        (,,,, uint16 admitVotes,) = q.reviewers(o1);
        assertEq(admitVotes, 1);
        assertEq(uint8(_role(o1)), uint8(QsafeReports.Role.Candidate));
        vm.prank(f1);
        q.voteAdmit(o1);
        assertEq(uint8(_role(o1)), uint8(QsafeReports.Role.Member));
    }

    function test_reapplyingStartsFreshRound() public {
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1);
        vm.prank(o1);
        q.withdrawApplication();
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1); // allowed again: new round
        assertEq(uint8(_role(o1)), uint8(QsafeReports.Role.Candidate));
    }

    // ------------------------------------------------------------ lazy count

    function test_activeCountFollowsTimeWithoutSync() public {
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1);
        vm.prank(f2);
        q.voteAdmit(o1);
        assertEq(q.activeReviewerCount(), 3);
        vm.warp(block.timestamp + 72 hours);
        assertEq(q.activeReviewerCount(), 4); // view counts it before any sync
        assertEq(q.activeSeq(o1), 0);
        q.sync();
        assertEq(q.activeSeq(o1), 4);
        assertEq(q.activeReviewerCount(), 4);
    }

    function test_leavingBeforeActivationIsSkipped() public {
        vm.prank(o1);
        q.stake{value: STAKE}();
        vm.prank(f1);
        q.voteAdmit(o1);
        vm.prank(f2);
        q.voteAdmit(o1);
        vm.prank(o1);
        q.leave(); // before activation
        vm.warp(block.timestamp + 72 hours);
        assertEq(q.activeReviewerCount(), 3);
        uint256 id = _report();
        assertEq(q.activeAtFiling(id), 3);
    }

    // ------------------------------------------------------------ fuzz

    /// With k outside reviewers admitted, a report resolves exactly when one side has the majority of 3 + k and more votes.
    function testFuzz_resolveFollowsSnapshotQuorum(uint8 k, uint8 ups, uint8 downs) public {
        k = uint8(bound(k, 0, 4));
        address[4] memory outs = [o1, o2, o3, o4];
        for (uint256 i; i < k; i++) _admit(outs[i]);
        uint256 n = 3 + k;
        assertEq(q.activeReviewerCount(), n);
        uint256 id = _report();
        uint256 need = n / 2 + 1 < 2 ? 2 : n / 2 + 1;
        assertEq(q.quorumFor(id), need);
        ups = uint8(bound(ups, 0, n));
        downs = uint8(bound(downs, 0, n - ups));
        for (uint256 i; i < ups; i++) _vote(members[i], id, true);
        for (uint256 i; i < downs; i++) _vote(members[ups + i], id, false);
        vm.warp(block.timestamp + 72 hours);
        bool decides = (ups >= need && ups > downs) || (downs >= need && downs > ups);
        if (decides) {
            q.resolve(id);
            assertEq(uint8(q.getReport(id).status), uint8(ups > downs ? QsafeReports.Status.Upheld : QsafeReports.Status.Rejected));
        } else {
            vm.expectRevert(QsafeReports.NoQuorum.selector);
            q.resolve(id);
        }
    }

    /// Admitting more reviewers after a report is filed never moves its quorum.
    function testFuzz_snapshotStableUnderAdmissions(uint8 k) public {
        k = uint8(bound(k, 0, 4));
        uint256 id = _report();
        address[4] memory outs = [o1, o2, o3, o4];
        for (uint256 i; i < k; i++) _admit(outs[i]);
        assertEq(q.quorumFor(id), 2);
        assertEq(q.activeAtFiling(id), 3);
        assertEq(q.activeReviewerCount(), 3 + k);
    }
}
