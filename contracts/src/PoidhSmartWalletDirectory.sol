// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PoidhSmartWalletDirectory
/// @notice Permissionless on-chain registry indexing EIP-7702 delegated bounty proxies owned by Smart Contract Wallets.
contract PoidhSmartWalletDirectory {
  struct ProxyRecord {
    address owner;
    address proxy;
    uint256 bountyId;
    bool isOpenBounty;
    string draftCid;
    uint256 createdAt;
  }

  mapping(address owner => ProxyRecord[]) private ownerRecords;
  mapping(uint256 bountyId => address proxy) public proxyByBountyId;
  mapping(address proxy => address owner) public ownerByProxy;

  event BountyProxyRegistered(
    address indexed owner,
    address indexed proxy,
    uint256 indexed bountyId,
    bool isOpenBounty,
    string draftCid,
    uint256 createdAt
  );

  error InvalidOwner();
  error BountyAlreadyRegistered(uint256 bountyId);

  /// @notice Called by the delegated EOA proxy (`msg.sender == proxy`) during bounty creation.
  function registerBountyProxy(
    address owner,
    uint256 bountyId,
    bool isOpenBounty,
    string calldata draftCid
  ) external {
    if (owner == address(0)) revert InvalidOwner();
    if (proxyByBountyId[bountyId] != address(0)) revert BountyAlreadyRegistered(bountyId);

    ProxyRecord memory record = ProxyRecord({
      owner: owner,
      proxy: msg.sender,
      bountyId: bountyId,
      isOpenBounty: isOpenBounty,
      draftCid: draftCid,
      createdAt: block.timestamp
    });

    ownerRecords[owner].push(record);
    proxyByBountyId[bountyId] = msg.sender;
    ownerByProxy[msg.sender] = owner;

    emit BountyProxyRegistered(owner, msg.sender, bountyId, isOpenBounty, draftCid, block.timestamp);
  }

  function getRecordsByOwner(address owner) external view returns (ProxyRecord[] memory) {
    return ownerRecords[owner];
  }

  function getRecordCount(address owner) external view returns (uint256) {
    return ownerRecords[owner].length;
  }

  function getProxyForBounty(uint256 bountyId) external view returns (address) {
    return proxyByBountyId[bountyId];
  }
}
