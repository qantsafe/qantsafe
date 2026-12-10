// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {QsafeReports} from "../src/QsafeReports.sol";

/// Runs only with --fork-url pointing at Robinhood Chain (chain 4663).
contract QsafeForkTest is Test {
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;

    function setUp() public {
        if (block.chainid != 4663) vm.skip(true);
    }

    /// Deploys with the chosen parameters on a fork of the live chain and runs one full report + dispute + quorum cycle.
    function test_fork_fullCycle() public {
        address[] memory founders = new address[](3);
        for (uint256 i; i < 3; i++) {
            founders[i] = address(uint160(0xF000 + i));
            vm.deal(founders[i], 1 ether);
        }
        QsafeReports q = new QsafeReports(0.005 ether, 0.01 ether, 2, founders);
        for (uint256 i; i < 3; i++) {
            vm.prank(founders[i]);
            q.stake{value: 0.01 ether}();
        }
        address rep = makeAddr("rep");
        address dis = makeAddr("dis");
        vm.deal(rep, 1 ether);
        vm.deal(dis, 1 ether);
        vm.prank(rep);
        uint256 id = q.report{value: 0.005 ether}(PERMIT2, keccak256("evidence"), "fork run");
        vm.prank(dis);
        q.dispute{value: 0.005 ether}(id, "fork run");
        vm.prank(founders[0]);
        q.vote(id, false);
        vm.prank(founders[1]);
        q.vote(id, false);
        vm.warp(block.timestamp + 72 hours);
        q.resolve(id);
        assertEq(q.credit(dis), 0.01 ether);
        assertEq(address(q).balance, q.totalCredit() + q.totalBonds() + q.totalStakes());
    }

    /// Permit2 is deployed at its canonical address on Robinhood Chain.
    function test_fork_permit2Exists() public view {
        assertGt(PERMIT2.code.length, 1000);
    }
}
