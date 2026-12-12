// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QsafeReports} from "../src/QsafeReports.sol";

/// Random sequences of every public action by a small cast of actors.
contract QsafeHandler is Test {
    QsafeReports public q;
    address[] public actors;
    uint256 public withdrawn;

    constructor(QsafeReports q_, address[] memory actors_) {
        q = q_;
        actors = actors_;
    }

    function _a(uint256 s) internal view returns (address) {
        return actors[s % actors.length];
    }

    function report(uint256 s, uint256 spenderSeed) external {
        address a = _a(s);
        uint256 bond = q.BOND();
        vm.prank(a);
        try q.report{value: bond}(address(uint160(1 + (spenderSeed % 3))), keccak256(abi.encode(s)), "") {} catch {}
    }

    function dispute(uint256 s, uint256 id) external {
        uint256 n = q.reportCount();
        if (n == 0) return;
        uint256 bond = q.BOND();
        vm.prank(_a(s));
        try q.dispute{value: bond}(id % n, "") {} catch {}
    }

    function vote(uint256 s, uint256 id, bool up) external {
        uint256 n = q.reportCount();
        if (n == 0) return;
        vm.prank(_a(s));
        try q.vote(id % n, up) {} catch {}
    }

    function resolve(uint256 id) external {
        uint256 n = q.reportCount();
        if (n == 0) return;
        try q.resolve(id % n) {} catch {}
    }

    function expire(uint256 id) external {
        uint256 n = q.reportCount();
        if (n == 0) return;
        try q.expire(id % n) {} catch {}
    }

    function stake(uint256 s) external {
        uint256 st = q.REVIEWER_STAKE();
        vm.prank(_a(s));
        try q.stake{value: st}() {} catch {}
    }

    function admit(uint256 s, uint256 t) external {
        vm.prank(_a(s));
        try q.voteAdmit(_a(t)) {} catch {}
    }

    function remove(uint256 s, uint256 t) external {
        vm.prank(_a(s));
        try q.voteRemove(_a(t)) {} catch {}
    }

    function leave(uint256 s) external {
        vm.prank(_a(s));
        try q.leave() {} catch {}
    }

    function finishExit(uint256 t) external {
        try q.finishExit(_a(t)) {} catch {}
    }

    function withdrawApp(uint256 s) external {
        vm.prank(_a(s));
        try q.withdrawApplication() {} catch {}
    }

    function withdraw(uint256 s) external {
        address a = _a(s);
        uint256 c = q.credit(a);
        vm.prank(a);
        try q.withdraw() {
            withdrawn += c;
        } catch {}
    }

    function sync() external {
        q.sync();
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 10 days));
    }
}

contract QsafeInvariantTest is Test {
    QsafeReports q;
    QsafeHandler h;
    address[] actors;

    function setUp() public {
        vm.warp(1_765_400_000);
        for (uint256 i; i < 6; i++) {
            address a = address(uint160(0xA000 + i));
            actors.push(a);
            vm.deal(a, 100 ether);
        }
        address[] memory founders = new address[](3);
        founders[0] = actors[0];
        founders[1] = actors[1];
        founders[2] = actors[2];
        q = new QsafeReports(0.005 ether, 0.01 ether, founders);
        h = new QsafeHandler(q, actors);
        targetContract(address(h));
    }

    /// Every wei the contract holds is owed to someone: a credit, a bond of an open report, or a stake.
    function invariant_balanceEqualsObligations() public view {
        assertEq(address(q).balance, q.totalCredit() + q.totalBonds() + q.totalStakes());
    }

    /// Bonds held equal the bonds of reports that are still open.
    function invariant_bondsMatchOpenReports() public view {
        uint256 sum;
        uint256 n = q.reportCount();
        for (uint256 i; i < n; i++) {
            QsafeReports.Report memory r = q.getReport(i);
            if (r.status == QsafeReports.Status.Open) sum += r.disputer == address(0) ? q.BOND() : 2 * q.BOND();
        }
        assertEq(sum, q.totalBonds());
    }

    /// Per-spender counters add up.
    function invariant_summariesAddUp() public view {
        for (uint160 s = 1; s <= 3; s++) {
            QsafeReports.SpenderSummary memory x = q.spenderSummary(address(s));
            assertEq(uint256(x.total), uint256(x.open) + x.upheld + x.rejected + x.expired);
        }
    }

    /// The active count (with or without a pending sync) equals the actors the contract calls active, and never exceeds members.
    function invariant_activeCountMatches() public view {
        uint256 n;
        for (uint256 i; i < actors.length; i++) if (q.isActiveReviewer(actors[i])) n++;
        assertEq(q.activeReviewerCount(), n);
        assertLe(n, q.memberCount());
    }

    /// A reviewer holds an activation number only while it is an active member.
    function invariant_activeSeqOnlyForActiveMembers() public view {
        for (uint256 i; i < actors.length; i++) {
            if (q.activeSeq(actors[i]) != 0) assertTrue(q.isActiveReviewer(actors[i]));
        }
    }

    /// No report was ever decided below its own snapshotted quorum or without more votes than the other side.
    function invariant_decidedReportsMetTheirQuorum() public view {
        uint256 n = q.reportCount();
        for (uint256 i; i < n; i++) {
            QsafeReports.Report memory r = q.getReport(i);
            uint256 need = q.quorumFor(i);
            if (r.status == QsafeReports.Status.Upheld) assertTrue(r.upholdVotes >= need && r.upholdVotes > r.rejectVotes);
            if (r.status == QsafeReports.Status.Rejected) assertTrue(r.rejectVotes >= need && r.rejectVotes > r.upholdVotes);
            assertGe(need, 2);
        }
    }

    /// Credits per actor add up to the total.
    function invariant_creditsAddUp() public view {
        uint256 sum;
        for (uint256 i; i < actors.length; i++) sum += q.credit(actors[i]);
        assertEq(sum, q.totalCredit());
    }
}
