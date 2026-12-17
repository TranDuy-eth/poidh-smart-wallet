// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PoidhSmartWalletDirectory} from "./PoidhSmartWalletDirectory.sol";

interface IPoidhV3 {
  function bountyCounter() external view returns (uint256);
  function createSoloBounty(string calldata name, string calldata description) external payable;
  function createOpenBounty(string calldata name, string calldata description) external payable;
  function acceptClaim(uint256 bountyId, uint256 claimId) external;
  function submitClaimForVote(uint256 bountyId, uint256 claimId) external;
  function resolveVote(uint256 bountyId) external;
  function cancelSoloBounty(uint256 bountyId) external;
  function cancelOpenBounty(uint256 bountyId) external;
  function withdrawTo(address payable to) external;
}

interface IPoidhClaimNFT721 {
  function ownerOf(uint256 tokenId) external view returns (address);
  function transferFrom(address from, address to, uint256 tokenId) external;
}

/// @title Poidh7702Delegate
/// @notice Non-custodial EIP-7702 singleton delegate allowing Smart Contract Wallets (Safe, ERC-4337, Coinbase Smart Wallet)
/// to create, fund, manage, vote, cancel, and receive winning PoidhClaimNFTs without changing PoidhV3.
/// @dev Uses ERC-7201 namespaced storage so each delegated EOA stores its own immutable owner Smart Wallet.
contract Poidh7702Delegate {
  /// @custom:storage-location erc7201:poidh.smartwallet.delegate.v1
  struct DelegateStorage {
    address owner;
    bool initialized;
  }

  // keccak256(abi.encode(uint256(keccak256("poidh.smartwallet.delegate.v1")) - 1)) & ~bytes32(uint256(0xff))
  bytes32 private constant DELEGATE_STORAGE_SLOT =
    0x7c976b7938c1a525de047f71225d0ff47e883e9f9d604438b1be75cf7c89b600;

  IPoidhV3 public immutable poidh;
  IPoidhClaimNFT721 public immutable poidhNft;
  PoidhSmartWalletDirectory public immutable directory;

  event ProxyInitializedAndBountyCreated(
    address indexed ownerSmartWallet,
    address indexed proxyAccount,
    uint256 indexed bountyId,
    bool isOpenBounty,
    uint256 amountWei,
    string draftCid
  );
  event WinnerAcceptedAndNftDelivered(
    address indexed ownerSmartWallet,
    uint256 indexed bountyId,
    uint256 indexed claimId
  );
  event BountyCancelledAndRefunded(
    address indexed ownerSmartWallet,
    uint256 indexed bountyId,
    uint256 refundedWei
  );
  event NftSweptToOwner(address indexed ownerSmartWallet, uint256 indexed claimId);
  event FundsSweptToOwner(address indexed ownerSmartWallet, uint256 amountWei);

  error AlreadyInitialized();
  error InvalidOwner();
  error UnauthorizedCaller();
  error UnauthorizedInitializer();
  error InsufficientBalance();
  error EthTransferFailed();

  constructor(address _poidh, address _poidhNft, address _directory) {
    require(_poidh != address(0) && _poidhNft != address(0) && _directory != address(0), "zero address");
    poidh = IPoidhV3(_poidh);
    poidhNft = IPoidhClaimNFT721(_poidhNft);
    directory = PoidhSmartWalletDirectory(_directory);
  }

  function _getStorage() private pure returns (DelegateStorage storage s) {
    bytes32 slot = DELEGATE_STORAGE_SLOT;
    assembly {
      s.slot := slot
    }
  }

  modifier onlyOwner() {
    DelegateStorage storage s = _getStorage();
    if (!s.initialized || msg.sender != s.owner) revert UnauthorizedCaller();
    _;
  }

  function owner() external view returns (address) {
    return _getStorage().owner;
  }

  function initialized() external view returns (bool) {
    return _getStorage().initialized;
  }

  /// @notice Atomically binds this EIP-7702 delegated account to `ownerSmartWallet`, creates the POIDH bounty,
  /// registers it in the directory, and optionally sweeps excess gas dust back to `ownerSmartWallet`.
  function initializeAndCreate(
    address ownerSmartWallet,
    bool isOpenBounty,
    string calldata title,
    string calldata description,
    string calldata draftCid,
    uint256 bountyAmount,
    bool refundDust
  ) external payable returns (uint256 bountyId) {
    DelegateStorage storage s = _getStorage();
    if (s.initialized) revert AlreadyInitialized();
    if (ownerSmartWallet == address(0)) revert InvalidOwner();
    if (msg.sender != address(this) && msg.sender != ownerSmartWallet) revert UnauthorizedInitializer();
    if (address(this).balance < bountyAmount) revert InsufficientBalance();

    s.owner = ownerSmartWallet;
    s.initialized = true;

    bountyId = poidh.bountyCounter();
    if (isOpenBounty) {
      poidh.createOpenBounty{value: bountyAmount}(title, description);
    } else {
      poidh.createSoloBounty{value: bountyAmount}(title, description);
    }

    directory.registerBountyProxy(ownerSmartWallet, bountyId, isOpenBounty, draftCid);

    emit ProxyInitializedAndBountyCreated(
      ownerSmartWallet,
      address(this),
      bountyId,
      isOpenBounty,
      bountyAmount,
      draftCid
    );

    if (refundDust) {
      uint256 leftover = address(this).balance;
      if (leftover > 0) {
        (bool ok,) = payable(ownerSmartWallet).call{value: leftover}("");
        if (ok) {
          emit FundsSweptToOwner(ownerSmartWallet, leftover);
        }
      }
    }
  }

  /// @notice Solo bounty management: accepts `claimId` on PoidhV3 and atomically transfers the resulting NFT to `owner`.
  function acceptClaimAndDeliverNFT(uint256 bountyId, uint256 claimId) external onlyOwner {
    address targetOwner = _getStorage().owner;
    poidh.acceptClaim(bountyId, claimId);
    poidhNft.transferFrom(address(this), targetOwner, claimId);
    emit WinnerAcceptedAndNftDelivered(targetOwner, bountyId, claimId);
  }

  /// @notice Open bounty management: nominates a claim for contributor weighted voting.
  function submitClaimForVote(uint256 bountyId, uint256 claimId) external onlyOwner {
    poidh.submitClaimForVote(bountyId, claimId);
  }

  /// @notice Resolves a finished open bounty vote and delivers the winning NFT directly to `owner`.
  function resolveVoteAndDeliverNFT(uint256 bountyId, uint256 expectedClaimId) external {
    DelegateStorage storage s = _getStorage();
    if (!s.initialized) revert UnauthorizedCaller();
    poidh.resolveVote(bountyId);
    if (poidhNft.ownerOf(expectedClaimId) == address(this)) {
      poidhNft.transferFrom(address(this), s.owner, expectedClaimId);
      emit WinnerAcceptedAndNftDelivered(s.owner, bountyId, expectedClaimId);
    }
  }

  /// @notice Cancels the bounty on PoidhV3 and pulls 100% of the issuer's ETH refund directly to `owner`.
  function cancelAndWithdrawToOwner(uint256 bountyId, bool isOpenBounty) external onlyOwner {
    address targetOwner = _getStorage().owner;
    if (isOpenBounty) {
      poidh.cancelOpenBounty(bountyId);
    } else {
      poidh.cancelSoloBounty(bountyId);
    }
    uint256 balBefore = targetOwner.balance;
    poidh.withdrawTo(payable(targetOwner));
    uint256 extra = address(this).balance;
    if (extra > 0) {
      (bool ok,) = payable(targetOwner).call{value: extra}("");
      if (!ok) revert EthTransferFailed();
    }
    emit BountyCancelledAndRefunded(targetOwner, bountyId, targetOwner.balance - balBefore);
  }

  /// @notice Hardwired recovery: anyone may push a held claim NFT exclusively to `owner`.
  function sweepNftToOwner(uint256 claimId) external {
    DelegateStorage storage s = _getStorage();
    if (!s.initialized) revert UnauthorizedCaller();
    poidhNft.transferFrom(address(this), s.owner, claimId);
    emit NftSweptToOwner(s.owner, claimId);
  }

  /// @notice Hardwired recovery: anyone may sweep leftover ETH exclusively to `owner`.
  function sweepFundsToOwner() external {
    DelegateStorage storage s = _getStorage();
    if (!s.initialized) revert UnauthorizedCaller();
    uint256 amount = address(this).balance;
    if (amount > 0) {
      (bool ok,) = payable(s.owner).call{value: amount}("");
      if (!ok) revert EthTransferFailed();
      emit FundsSweptToOwner(s.owner, amount);
    }
  }

  function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
    return this.onERC721Received.selector;
  }

  receive() external payable {}
}
