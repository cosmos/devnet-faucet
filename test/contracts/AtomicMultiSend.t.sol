// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import "../../src/AtomicMultiSend.sol";
import "../../src/tokens/WBTC.sol";
import "../../src/tokens/PEPE.sol";
import "../../src/tokens/USDT.sol";

contract AtomicMultiSendTest is Test {
    AtomicMultiSend public multiSend;
    WBTC public wbtc;
    PEPE public pepe;
    USDT public usdt;

    address public owner = address(this);
    address public recipient1 = address(0x1);
    address public recipient2 = address(0x2);
    address public recipient3 = address(0x3);

    function setUp() public {
        // Deploy contracts
        multiSend = new AtomicMultiSend();
        wbtc = new WBTC();
        pepe = new PEPE();
        usdt = new USDT();

        // Mint tokens to owner
        wbtc.mint(owner, 1000 * 10**8); // 1000 WBTC
        pepe.mint(owner, 1000000 * 10**18); // 1M PEPE
        usdt.mint(owner, 1000000 * 10**6); // 1M USDT

        // Approve multiSend to spend tokens
        wbtc.approve(address(multiSend), type(uint256).max);
        pepe.approve(address(multiSend), type(uint256).max);
        usdt.approve(address(multiSend), type(uint256).max);
    }

    function testBatchTransfer() public {
        // Prepare batch transfer data
        address[] memory tokens = new address[](3);
        tokens[0] = address(wbtc);
        tokens[1] = address(pepe);
        tokens[2] = address(usdt);

        uint256[] memory amounts = new uint256[](3);
        amounts[0] = 1 * 10**8; // 1 WBTC
        amounts[1] = 1000 * 10**18; // 1000 PEPE
        amounts[2] = 1000 * 10**6; // 1000 USDT

        // Execute batch transfer
        multiSend.batchTransfer(recipient1, tokens, amounts);

        // Verify balances
        assertEq(wbtc.balanceOf(recipient1), 1 * 10**8);
        assertEq(pepe.balanceOf(recipient1), 1000 * 10**18);
        assertEq(usdt.balanceOf(recipient1), 1000 * 10**6);
    }

    function testMultipleRecipients() public {
        address[] memory recipients = new address[](3);
        recipients[0] = recipient1;
        recipients[1] = recipient2;
        recipients[2] = recipient3;

        for (uint i = 0; i < recipients.length; i++) {
            address[] memory tokens = new address[](1);
            tokens[0] = address(wbtc);

            uint256[] memory amounts = new uint256[](1);
            amounts[0] = 1 * 10**8; // 1 WBTC each

            multiSend.batchTransfer(recipients[i], tokens, amounts);
        }

        // Verify each recipient got their tokens
        assertEq(wbtc.balanceOf(recipient1), 1 * 10**8);
        assertEq(wbtc.balanceOf(recipient2), 1 * 10**8);
        assertEq(wbtc.balanceOf(recipient3), 1 * 10**8);
    }

    function testFailInsufficientBalance() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(wbtc);

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 10000 * 10**8; // More than we have

        // This should fail
        multiSend.batchTransfer(recipient1, tokens, amounts);
    }

    function testFailUnauthorizedTransfer() public {
        // Remove approval
        wbtc.approve(address(multiSend), 0);

        address[] memory tokens = new address[](1);
        tokens[0] = address(wbtc);

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 * 10**8;

        // This should fail due to no approval
        multiSend.batchTransfer(recipient1, tokens, amounts);
    }

    function testEmptyTransfer() public {
        address[] memory tokens = new address[](0);
        uint256[] memory amounts = new uint256[](0);

        // Empty transfer should succeed but do nothing
        multiSend.batchTransfer(recipient1, tokens, amounts);

        assertEq(wbtc.balanceOf(recipient1), 0);
    }

    function testMismatchedArrays() public {
        address[] memory tokens = new address[](2);
        tokens[0] = address(wbtc);
        tokens[1] = address(pepe);

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 * 10**8;

        // Should revert due to mismatched array lengths
        vm.expectRevert();
        multiSend.batchTransfer(recipient1, tokens, amounts);
    }
}