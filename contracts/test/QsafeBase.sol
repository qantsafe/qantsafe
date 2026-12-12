// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QsafeReports} from "../src/QsafeReports.sol";

/// Shared setup: the parameters chosen for the Robinhood Chain deploy (see internal notes), three founding reviewers who
/// have staked, so three active reviewers and a quorum of 2.
abstract contract QsafeBase is Test {
    uint256 internal constant BOND = 0.005 ether;
    uint256 internal constant STAKE = 0.01 ether;

    QsafeReports internal q;
    address internal f1 = makeAddr("founder1");
    address internal f2 = makeAddr("founder2");
    address internal f3 = makeAddr("founder3");
    address internal reporter = makeAddr("reporter");
    address internal disputer = makeAddr("disputer");
    address internal spender = makeAddr("spender");
    address internal outsider = makeAddr("outsider");
    bytes32 internal constant EVIDENCE = keccak256("drain tx");

    function setUp() public virtual {
        vm.warp(1_765_400_000);
        address[] memory founders = new address[](3);
        founders[0] = f1;
        founders[1] = f2;
        founders[2] = f3;
        q = new QsafeReports(BOND, STAKE, founders);
        for (uint256 i; i < 3; i++) {
            vm.deal(founders[i], 1 ether);
            vm.prank(founders[i]);
            q.stake{value: STAKE}();
        }
        vm.deal(reporter, 1 ether);
        vm.deal(disputer, 1 ether);
        vm.deal(outsider, 1 ether);
    }

    function _report() internal returns (uint256 id) {
        vm.prank(reporter);
        id = q.report{value: BOND}(spender, EVIDENCE, "drained USDG");
    }

    function _dispute(uint256 id) internal {
        vm.prank(disputer);
        q.dispute{value: BOND}(id, "this was a normal swap");
    }

    function _votes(uint256 id, bool uphold) internal {
        vm.prank(f1);
        q.vote(id, uphold);
        vm.prank(f2);
        q.vote(id, uphold);
    }

    function _held() internal view returns (uint256) {
        return q.totalCredit() + q.totalBonds() + q.totalStakes();
    }
}
