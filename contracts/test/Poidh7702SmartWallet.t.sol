// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PoidhSmartWalletDirectory} from "../src/PoidhSmartWalletDirectory.sol";
import {Poidh7702Delegate, IPoidhV3, IPoidhClaimNFT721} from "../src/Poidh7702Delegate.sol";

interface Vm {
  function signAndAttachDelegation(address implementation, uint256 privateKey) external;
  function prank(address msgSender) external;
  function prank(address msgSender, address txOrigin) external;
  function startPrank(address msgSender) external;
  function stopPrank() external;
  function deal(address who, uint256 newBalance) external;
  function expectRevert(bytes4 revertSelector) external;
  function expectRevert(bytes calldata revertData) external;
  function warp(uint256 newTimestamp) external;
}

interface ISafeProxyFactory {
  function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce)
    external
    returns (address proxy);
}

interface ISafe {
  function setup(
    address[] calldata _owners,
    uint256 _threshold,
    address to,
    bytes calldata data,
    address fallbackHandler,
    address paymentToken,
    uint256 payment,
    address payable paymentReceiver
  ) external;

  function execTransaction(
    address to,
    uint256 value,
    bytes calldata data,
    uint8 operation,
    uint256 safeTxGas,
    uint256 baseGas,
    uint256 gasPrice,
    address gasToken,
    address payable refundReceiver,
    bytes memory signatures
  ) external payable returns (bool success);

  function nonce() external view returns (uint256);
  function getTransactionHash(
    address to,
    uint256 value,
    bytes calldata data,
    uint8 operation,
    uint256 safeTxGas,
    uint256 baseGas,
    uint256 gasPrice,
    address gasToken,
    address refundReceiver,
    uint256 _nonce
  ) external view returns (bytes32);
}

contract MockSmartWallet {
  function forward(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
    (bool ok, bytes memory ret) = target.call{value: value}(data);
    if (!ok) {
      assembly {
        revert(add(ret, 32), mload(ret))
      }
    }
    return ret;
  }

  receive() external payable {}
}

contract Poidh7702SmartWalletTest {
  Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

  address constant POIDH_V3_BASE = 0x5555Fa783936C260f77385b4E153B9725feF1719;
  address constant POIDH_NFT_BASE = 0x27E117Cc9A8DA363442e7Bd0618939E3EEEACF6A;
  address constant SAFE_FACTORY_BASE = 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2;
  address constant SAFE_L2_SINGLETON = 0x3E5c63644E683549055b9Be8653de26E0B4CD36E;
  address constant SAFE_FALLBACK_HANDLER = 0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4;

  uint256 constant DELEGATE_PK = 0xA11CE;
  address delegateAddr = address(0x1337); // overridden in setUp via addr(pk)
  address constant CLAIMANT = address(0xC1A117);
  address constant ATTACKER = address(0xBAD);

  PoidhSmartWalletDirectory directory;
  Poidh7702Delegate delegateImpl;
  MockSmartWallet safeMock;

  function setUp() public {
    directory = new PoidhSmartWalletDirectory();
    delegateImpl = new Poidh7702Delegate(POIDH_V3_BASE, POIDH_NFT_BASE, address(directory));
    safeMock = new MockSmartWallet();
    vm.deal(address(safeMock), 1 ether);
    vm.deal(CLAIMANT, 0.1 ether);
    vm.deal(ATTACKER, 0.1 ether);
  }

  function test_DirectContractWalletRevertsOnPoidhV3() public {
    bytes4 selector = bytes4(keccak256("ContractsCannotCreateBounties()"));
    vm.expectRevert(selector);
    safeMock.forward{value: 0.001 ether}(
      POIDH_V3_BASE,
      0.001 ether,
      abi.encodeWithSelector(IPoidhV3.createSoloBounty.selector, "Direct", "Should revert")
    );
  }

  function test_CanonicalSafeProxy_FullEIP7702Lifecycle_AcceptAndDeliverNFT() public {
    address[] memory owners = new address[](1);
    owners[0] = address(this);
    bytes memory initData = abi.encodeWithSelector(
      ISafe.setup.selector,
      owners,
      1,
      address(0),
      "",
      SAFE_FALLBACK_HANDLER,
      address(0),
      0,
      payable(address(0))
    );
    address safeProxy = ISafeProxyFactory(SAFE_FACTORY_BASE).createProxyWithNonce(SAFE_L2_SINGLETON, initData, 99123);
    vm.deal(safeProxy, 0.01 ether);

    // Derive EOA address for DELEGATE_PK via foundry vm.addr
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK));
    require(okAddr, "vm.addr failed");
    address runner = abi.decode(retAddr, (address));

    // Step 1: Safe funds runner `D`
    // Use pre-validated Safe signature (owner == msg.sender)
    bytes memory preSig = abi.encodePacked(uint256(uint160(address(this))), uint256(0), uint8(1));
    bool funded = ISafe(safeProxy).execTransaction(runner, 0.0015 ether, "", 0, 0, 0, 0, address(0), payable(address(0)), preSig);
    require(funded, "Safe funding failed");

    // Step 2: Runner `D` attaches EIP-7702 delegation and creates solo bounty on live PoidhV3 Base fork
    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK);
    vm.prank(runner, runner);
    uint256 bountyId = Poidh7702Delegate(payable(runner)).initializeAndCreate(
      safeProxy,
      false,
      "Safe + EIP-7702 Solo Bounty",
      "Testing non-custodial Safe lifecycle on Base fork",
      "bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm",
      0.001 ether,
      true
    );

    require(Poidh7702Delegate(payable(runner)).owner() == safeProxy, "owner mismatch");
    require(directory.getProxyForBounty(bountyId) == runner, "directory mismatch");
    require(runner.balance == 0, "dust not swept");

    // Step 3: Claimant submits a claim on PoidhV3
    uint256 expectedClaimId = _claimCounter();
    vm.prank(CLAIMANT, CLAIMANT);
    (bool okClaim,) = POIDH_V3_BASE.call(
      abi.encodeWithSignature(
        "createClaim(uint256,string,string,string)",
        bountyId,
        "Proof Claim",
        "Work completed",
        "https://poidh.xyz/Logo_poidh.svg"
      )
    );
    require(okClaim, "createClaim failed");

    // Step 4: Safe calls runner.acceptClaimAndDeliverNFT directly -> NFT lands in SafeProxy!
    bytes memory acceptCall = abi.encodeWithSelector(
      Poidh7702Delegate.acceptClaimAndDeliverNFT.selector,
      bountyId,
      expectedClaimId
    );
    bool accepted = ISafe(safeProxy).execTransaction(runner, 0, acceptCall, 0, 0, 0, 0, address(0), payable(address(0)), preSig);
    require(accepted, "Safe acceptClaimAndDeliverNFT failed");

    require(IPoidhClaimNFT721(POIDH_NFT_BASE).ownerOf(expectedClaimId) == safeProxy, "NFT not delivered to Safe");

    // Step 5: Claimant withdraws payout
    uint256 balBefore = CLAIMANT.balance;
    vm.prank(CLAIMANT, CLAIMANT);
    IPoidhV3(POIDH_V3_BASE).withdrawTo(payable(CLAIMANT));
    require(CLAIMANT.balance - balBefore == 0.000975 ether, "incorrect payout");
  }

  function test_OpenBounty_VoteAndResolveDeliversNFT() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 1));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 1);
    vm.prank(runner, runner);
    uint256 bountyId = Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      true,
      "Open Bounty",
      "Multiplayer test",
      "bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm",
      0.001 ether,
      false
    );

    // External contributor joins open bounty
    vm.prank(ATTACKER, ATTACKER);
    (bool okJoin,) = POIDH_V3_BASE.call{value: 0.001 ether}(abi.encodeWithSignature("joinOpenBounty(uint256)", bountyId));
    require(okJoin, "join failed");

    uint256 claimId = _claimCounter();
    vm.prank(CLAIMANT, CLAIMANT);
    (bool okClaim,) = POIDH_V3_BASE.call(
      abi.encodeWithSignature("createClaim(uint256,string,string,string)", bountyId, "Open Proof", "Done", "https://poidh.xyz/Logo_poidh.svg")
    );
    require(okClaim);

    // Smart wallet nominates claim for voting
    safeMock.forward(runner, 0, abi.encodeWithSelector(Poidh7702Delegate.submitClaimForVote.selector, bountyId, claimId));

    // Contributor votes YES
    vm.prank(ATTACKER, ATTACKER);
    (bool okVote,) = POIDH_V3_BASE.call(abi.encodeWithSignature("voteClaim(uint256,bool)", bountyId, true));
    require(okVote);

    // Warp 2 days + 1s and resolve permissionlessly -> NFT lands in safeMock!
    vm.warp(block.timestamp + 2 days + 1);
    Poidh7702Delegate(payable(runner)).resolveVoteAndDeliverNFT(bountyId, claimId);
    require(IPoidhClaimNFT721(POIDH_NFT_BASE).ownerOf(claimId) == address(safeMock), "NFT not delivered after open vote");
  }

  function test_CancelAndWithdrawToOwner() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 2));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 2);
    vm.prank(runner, runner);
    uint256 bountyId = Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Cancel Test",
      "Refund to smart wallet",
      "bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm",
      0.001 ether,
      true
    );

    uint256 beforeBal = address(safeMock).balance;
    safeMock.forward(runner, 0, abi.encodeWithSelector(Poidh7702Delegate.cancelAndWithdrawToOwner.selector, bountyId, false));
    require(address(safeMock).balance - beforeBal == 0.001 ether, "refund mismatch");
  }

  function test_RevertWhen_NonOwnerCallsAcceptOrCancel() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 3));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.001 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 3);
    vm.prank(runner, runner);
    uint256 bountyId = Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Auth Test",
      "Guard test",
      "",
      0.001 ether,
      false
    );

    vm.prank(ATTACKER, ATTACKER);
    vm.expectRevert(Poidh7702Delegate.UnauthorizedCaller.selector);
    Poidh7702Delegate(payable(runner)).cancelAndWithdrawToOwner(bountyId, false);
  }

  function test_RevertWhen_Reinitialized() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 4));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 4);
    vm.prank(runner, runner);
    Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Once",
      "Init once",
      "",
      0.001 ether,
      false
    );

    vm.prank(ATTACKER, ATTACKER);
    vm.expectRevert(Poidh7702Delegate.AlreadyInitialized.selector);
    Poidh7702Delegate(payable(runner)).initializeAndCreate(
      ATTACKER,
      false,
      "Hijack",
      "Should fail",
      "",
      0.001 ether,
      false
    );
  }

  function test_RevertWhen_UnauthorizedInitializerTriesToFrontrun() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 5));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 5);
    vm.prank(ATTACKER, ATTACKER);
    vm.expectRevert(Poidh7702Delegate.UnauthorizedInitializer.selector);
    Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Frontrun",
      "Should revert",
      "",
      0.001 ether,
      false
    );
  }

  function test_SweepFundsToOwner_HardwiredToOwner() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 6));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 6);
    vm.prank(runner, runner);
    Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Sweep Funds",
      "Keep dust first",
      "",
      0.001 ether,
      false
    );

    uint256 ownerBefore = address(safeMock).balance;
    vm.prank(ATTACKER, ATTACKER);
    Poidh7702Delegate(payable(runner)).sweepFundsToOwner();
    require(address(safeMock).balance - ownerBefore == 0.001 ether, "funds not swept to owner");
  }

  function test_SweepNftToOwner_HardwiredToOwner() public {
    (bool okAddr, bytes memory retAddr) = address(vm).call(abi.encodeWithSignature("addr(uint256)", DELEGATE_PK + 7));
    require(okAddr);
    address runner = abi.decode(retAddr, (address));
    vm.deal(runner, 0.002 ether);

    vm.signAndAttachDelegation(address(delegateImpl), DELEGATE_PK + 7);
    vm.prank(runner, runner);
    uint256 bountyId = Poidh7702Delegate(payable(runner)).initializeAndCreate(
      address(safeMock),
      false,
      "Sweep NFT",
      "Deliver NFT",
      "",
      0.001 ether,
      true
    );

    uint256 claimId = _claimCounter();
    vm.prank(CLAIMANT, CLAIMANT);
    (bool okClaim,) = POIDH_V3_BASE.call(
      abi.encodeWithSignature("createClaim(uint256,string,string,string)", bountyId, "Proof", "Done", "https://poidh.xyz/Logo_poidh.svg")
    );
    require(okClaim);

    safeMock.forward(runner, 0, abi.encodeWithSelector(Poidh7702Delegate.acceptClaimAndDeliverNFT.selector, bountyId, claimId));
    require(IPoidhClaimNFT721(POIDH_NFT_BASE).ownerOf(claimId) == address(safeMock), "NFT not delivered");
  }

  function test_RevertWhen_DirectoryDuplicateBountyId() public {
    vm.prank(ATTACKER);
    directory.registerBountyProxy(address(safeMock), 777, false, "cid1");
    vm.prank(ATTACKER);
    vm.expectRevert(abi.encodeWithSelector(PoidhSmartWalletDirectory.BountyAlreadyRegistered.selector, 777));
    directory.registerBountyProxy(address(safeMock), 777, false, "cid2");
  }

  function _claimCounter() internal view returns (uint256) {
    (bool ok, bytes memory ret) = POIDH_V3_BASE.staticcall(abi.encodeWithSignature("claimCounter()"));
    require(ok);
    return abi.decode(ret, (uint256));
  }
}
