// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import "../../src/tokens/WBTC.sol";
import "../../src/tokens/PEPE.sol";
import "../../src/tokens/USDT.sol";

contract TokensTest is Test {
    WBTC public wbtc;
    PEPE public pepe;
    USDT public usdt;

    address public owner = address(this);
    address public user1 = address(0x1);
    address public user2 = address(0x2);

    function setUp() public {
        wbtc = new WBTC();
        pepe = new PEPE();
        usdt = new USDT();
    }

    // WBTC Tests
    function testWBTCDecimals() public {
        assertEq(wbtc.decimals(), 8);
    }

    function testWBTCMint() public {
        uint256 amount = 100 * 10**8; // 100 WBTC
        wbtc.mint(user1, amount);
        assertEq(wbtc.balanceOf(user1), amount);
        assertEq(wbtc.totalSupply(), amount);
    }

    function testWBTCBurn() public {
        uint256 mintAmount = 100 * 10**8;
        uint256 burnAmount = 50 * 10**8;

        wbtc.mint(owner, mintAmount);
        wbtc.burn(burnAmount);

        assertEq(wbtc.balanceOf(owner), mintAmount - burnAmount);
        assertEq(wbtc.totalSupply(), mintAmount - burnAmount);
    }

    function testWBTCTransfer() public {
        uint256 amount = 100 * 10**8;
        wbtc.mint(owner, amount);

        wbtc.transfer(user1, amount);

        assertEq(wbtc.balanceOf(owner), 0);
        assertEq(wbtc.balanceOf(user1), amount);
    }

    // PEPE Tests
    function testPEPEDecimals() public {
        assertEq(pepe.decimals(), 18);
    }

    function testPEPEMint() public {
        uint256 amount = 1000000 * 10**18; // 1M PEPE
        pepe.mint(user1, amount);
        assertEq(pepe.balanceOf(user1), amount);
    }

    function testPEPEBurn() public {
        uint256 mintAmount = 1000000 * 10**18;
        uint256 burnAmount = 500000 * 10**18;

        pepe.mint(owner, mintAmount);
        pepe.burn(burnAmount);

        assertEq(pepe.balanceOf(owner), mintAmount - burnAmount);
    }

    // USDT Tests
    function testUSDTDecimals() public {
        assertEq(usdt.decimals(), 6);
    }

    function testUSDTMint() public {
        uint256 amount = 1000000 * 10**6; // 1M USDT
        usdt.mint(user1, amount);
        assertEq(usdt.balanceOf(user1), amount);
    }

    function testUSDTTransferFrom() public {
        uint256 amount = 1000 * 10**6;
        usdt.mint(user1, amount);

        // User1 approves owner to spend
        vm.prank(user1);
        usdt.approve(owner, amount);

        // Owner transfers from user1 to user2
        usdt.transferFrom(user1, user2, amount);

        assertEq(usdt.balanceOf(user1), 0);
        assertEq(usdt.balanceOf(user2), amount);
    }

    // Access Control Tests
    function testFailUnauthorizedMint() public {
        vm.prank(user1); // Switch to non-owner
        wbtc.mint(user2, 100 * 10**8); // Should fail
    }

    function testFailUnauthorizedBurn() public {
        wbtc.mint(user1, 100 * 10**8);

        vm.prank(user2); // User2 tries to burn user1's tokens
        wbtc.burnFrom(user1, 50 * 10**8); // Should fail without approval
    }

    // Approval Tests
    function testApprovalAndTransferFrom() public {
        uint256 amount = 100 * 10**8;
        wbtc.mint(user1, amount);

        // User1 approves owner
        vm.prank(user1);
        wbtc.approve(owner, amount);

        // Owner transfers from user1
        wbtc.transferFrom(user1, user2, amount);

        assertEq(wbtc.balanceOf(user1), 0);
        assertEq(wbtc.balanceOf(user2), amount);
        assertEq(wbtc.allowance(user1, owner), 0);
    }

    // Edge Cases
    function testZeroTransfer() public {
        wbtc.mint(owner, 100 * 10**8);

        uint256 balanceBefore = wbtc.balanceOf(owner);
        wbtc.transfer(user1, 0);

        assertEq(wbtc.balanceOf(owner), balanceBefore);
        assertEq(wbtc.balanceOf(user1), 0);
    }

    function testMaxSupply() public {
        // Test minting max uint256 (for tokens that don't have a cap)
        uint256 maxAmount = type(uint256).max;

        // This should work for PEPE (no cap)
        vm.expectRevert(); // Should revert due to overflow protection
        pepe.mint(user1, maxAmount);
    }
}