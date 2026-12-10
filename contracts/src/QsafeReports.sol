// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title QsafeReports
/// @notice Public, bonded reports about token spenders on Robinhood Chain.
///         Anyone can report a spender with an ETH bond and the hash of a transaction they present as evidence of a drain.
///         Anyone can dispute an open report by posting the same bond. Registered reviewers (each with a stake, admitted by a
///         quorum of reviewers and active only after a waiting period) vote; a report resolves only with a quorum of votes on one
///         side after the review wait. A report that never reaches a quorum expires and both bonds go back.
///
///         Powers, stated exactly:
///         - There is no owner, no admin key, no pause and no upgrade path. Parameters are fixed at deploy.
///         - Reviewers can only vote on reports and on admitting or removing reviewers. They cannot move anyone's bond or stake;
///           the payout rules below are fixed in code.
///         - The founding reviewers are named at deploy (the team). They must still stake before they can vote.
///
///         Payouts (credited, then withdrawn by the account itself):
///         - Upheld:  the reporter gets back the bond plus the disputer's bond, if there was a dispute.
///         - Rejected with a dispute: the disputer gets back the bond plus the reporter's bond.
///         - Rejected without a dispute: the reporter's bond is sent to the burn address. Nobody, team or reviewer, receives it.
///         - Expired (no quorum within 30 days): both bonds are credited back to whoever posted them.
///
///         Time windows use block.timestamp. On Robinhood Chain (Arbitrum Nitro) block.number is the Ethereum L1 block number,
///         so it is never used here.
contract QsafeReports {
    // ---------------------------------------------------------------- constants

    /// Reports can be disputed, and cannot be resolved, until this long after they were filed.
    uint64 public constant REVIEW_WAIT = 72 hours;
    /// An open report older than this can be expired by anyone; both bonds go back.
    uint64 public constant RESOLVE_DEADLINE = 30 days;
    /// A newly admitted reviewer can vote only after this delay.
    uint64 public constant ACTIVATION_DELAY = 72 hours;
    /// A leaving or removed reviewer gets the stake back after this delay.
    uint64 public constant EXIT_DELAY = 7 days;
    /// Bonds of rejected, undisputed reports go here.
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;
    /// Longest note accepted with a report or dispute, in bytes.
    uint256 public constant MAX_NOTE = 280;

    // ---------------------------------------------------------------- immutables

    /// Bond for a report, and the same amount for a dispute, in wei.
    uint256 public immutable BOND;
    /// Stake a reviewer locks while registered, in wei.
    uint256 public immutable REVIEWER_STAKE;
    /// Votes needed on one side to resolve a report, and to admit or remove a reviewer.
    uint256 public immutable QUORUM;

    // ---------------------------------------------------------------- reports

    enum Status {
        None,
        Open,
        Upheld,
        Rejected,
        Expired
    }

    struct Report {
        address spender;
        address reporter;
        address disputer;
        uint64 filedAt;
        uint64 disputedAt;
        uint64 closedAt;
        uint16 upholdVotes;
        uint16 rejectVotes;
        Status status;
        bytes32 evidenceTx;
    }

    struct SpenderSummary {
        uint32 total;
        uint32 open;
        uint32 upheld;
        uint32 rejected;
        uint32 expired;
    }

    Report[] private _reports;
    mapping(address => uint256[]) private _bySpender;
    mapping(address => SpenderSummary) private _summary;
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    // ---------------------------------------------------------------- reviewers

    enum Role {
        None,
        Founder, // named at deploy, not staked yet
        Candidate, // staked, waiting for admission votes
        Member, // staked and admitted; votes once activeFrom has passed
        Leaving, // stake returns after exitAt
        Gone
    }

    struct Reviewer {
        Role role;
        uint64 activeFrom;
        uint64 exitAt;
        uint32 epoch; // bumps on every role change so old admit/remove votes never count again
        uint16 admitVotes;
        uint16 removeVotes;
    }

    mapping(address => Reviewer) public reviewers;
    address[] private _reviewerList;
    mapping(address => mapping(uint32 => mapping(address => bool))) private _admitVoted;
    mapping(address => mapping(uint32 => mapping(address => bool))) private _removeVoted;
    /// Reviewers that are Member (whether or not active yet).
    uint256 public memberCount;

    // ---------------------------------------------------------------- money

    /// ETH credited to an account and not withdrawn yet.
    mapping(address => uint256) public credit;
    /// Sum of all credits.
    uint256 public totalCredit;
    /// Bonds held by open reports.
    uint256 public totalBonds;
    /// Stakes held for Candidate, Member and Leaving reviewers.
    uint256 public totalStakes;
    /// Total sent to the burn address.
    uint256 public totalBurned;

    uint256 private _lock = 1;

    // ---------------------------------------------------------------- events

    event Reported(uint256 indexed id, address indexed spender, address indexed reporter, bytes32 evidenceTx, string note);
    event Disputed(uint256 indexed id, address indexed disputer, string note);
    event Voted(uint256 indexed id, address indexed reviewer, bool uphold);
    event Resolved(uint256 indexed id, Status status, uint16 upholdVotes, uint16 rejectVotes);
    event ReportExpired(uint256 indexed id);
    event Credited(address indexed account, uint256 amount, uint256 indexed reportId);
    event Burned(uint256 indexed id, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);
    event FounderNamed(address indexed reviewer);
    event ReviewerStaked(address indexed reviewer, Role role, uint64 activeFrom);
    event AdmitVote(address indexed candidate, address indexed voter, uint16 votes);
    event ReviewerAdmitted(address indexed reviewer, uint64 activeFrom);
    event ApplicationWithdrawn(address indexed candidate);
    event RemoveVote(address indexed reviewer, address indexed voter, uint16 votes);
    event ReviewerLeaving(address indexed reviewer, uint64 exitAt, bool removed);
    event ReviewerGone(address indexed reviewer);

    // ---------------------------------------------------------------- errors

    error BadParams();
    error WrongValue();
    error ZeroSpender();
    error ZeroEvidence();
    error NoteTooLong();
    error UnknownReport();
    error NotOpen();
    error AlreadyDisputed();
    error DisputeWindowClosed();
    error SelfDispute();
    error NotActiveReviewer();
    error PartyCannotVote();
    error AlreadyVoted();
    error TooEarly();
    error NoQuorum();
    error NotExpirable();
    error WrongRole();
    error NothingToWithdraw();
    error TransferFailed();
    error Reentrancy();

    // Reason bits returned by the preview views, so a page can say why an action would fail before anyone signs.
    uint256 public constant R_WRONG_VALUE = 1;
    uint256 public constant R_ZERO_SPENDER = 2;
    uint256 public constant R_ZERO_EVIDENCE = 4;
    uint256 public constant R_UNKNOWN_REPORT = 8;
    uint256 public constant R_NOT_OPEN = 16;
    uint256 public constant R_ALREADY_DISPUTED = 32;
    uint256 public constant R_WINDOW_CLOSED = 64;
    uint256 public constant R_SELF = 128;
    uint256 public constant R_NOT_REVIEWER = 256;
    uint256 public constant R_PARTY = 512;
    uint256 public constant R_ALREADY_VOTED = 1024;
    uint256 public constant R_TOO_EARLY = 2048;
    uint256 public constant R_NO_QUORUM = 4096;

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(uint256 bond, uint256 reviewerStake, uint256 quorum, address[] memory founders) {
        if (bond == 0 || reviewerStake == 0 || quorum < 2 || quorum > type(uint16).max || founders.length < quorum) revert BadParams();
        BOND = bond;
        REVIEWER_STAKE = reviewerStake;
        QUORUM = quorum;
        for (uint256 i; i < founders.length; i++) {
            address f = founders[i];
            if (f == address(0) || reviewers[f].role != Role.None) revert BadParams();
            reviewers[f].role = Role.Founder;
            _reviewerList.push(f);
            emit FounderNamed(f);
        }
    }

    // ================================================================ reports

    /// @notice File a report about `spender`, presenting `evidenceTx` as the drain transaction. Send exactly BOND.
    function report(address spender, bytes32 evidenceTx, string calldata note) external payable nonReentrant returns (uint256 id) {
        if (msg.value != BOND) revert WrongValue();
        if (spender == address(0)) revert ZeroSpender();
        if (evidenceTx == bytes32(0)) revert ZeroEvidence();
        if (bytes(note).length > MAX_NOTE) revert NoteTooLong();
        id = _reports.length;
        _reports.push(
            Report({
                spender: spender,
                reporter: msg.sender,
                disputer: address(0),
                filedAt: uint64(block.timestamp),
                disputedAt: 0,
                closedAt: 0,
                upholdVotes: 0,
                rejectVotes: 0,
                status: Status.Open,
                evidenceTx: evidenceTx
            })
        );
        _bySpender[spender].push(id);
        SpenderSummary storage s = _summary[spender];
        s.total++;
        s.open++;
        totalBonds += msg.value;
        emit Reported(id, spender, msg.sender, evidenceTx, note);
    }

    /// @notice Dispute an open report within REVIEW_WAIT of its filing. Send exactly BOND. One dispute per report.
    function dispute(uint256 id, string calldata note) external payable nonReentrant {
        if (msg.value != BOND) revert WrongValue();
        if (bytes(note).length > MAX_NOTE) revert NoteTooLong();
        Report storage r = _get(id);
        if (r.status != Status.Open) revert NotOpen();
        if (r.disputer != address(0)) revert AlreadyDisputed();
        if (block.timestamp >= uint256(r.filedAt) + REVIEW_WAIT) revert DisputeWindowClosed();
        if (msg.sender == r.reporter) revert SelfDispute();
        r.disputer = msg.sender;
        r.disputedAt = uint64(block.timestamp);
        totalBonds += msg.value;
        emit Disputed(id, msg.sender, note);
    }

    /// @notice An active reviewer votes once on an open report. Reporter and disputer cannot vote on their own report.
    function vote(uint256 id, bool uphold) external {
        Report storage r = _get(id);
        if (r.status != Status.Open) revert NotOpen();
        if (!isActiveReviewer(msg.sender)) revert NotActiveReviewer();
        if (msg.sender == r.reporter || msg.sender == r.disputer) revert PartyCannotVote();
        if (hasVoted[id][msg.sender]) revert AlreadyVoted();
        hasVoted[id][msg.sender] = true;
        if (uphold) r.upholdVotes++;
        else r.rejectVotes++;
        emit Voted(id, msg.sender, uphold);
    }

    /// @notice Anyone closes a report once REVIEW_WAIT has passed and one side has a quorum and more votes than the other.
    function resolve(uint256 id) external nonReentrant {
        Report storage r = _get(id);
        if (r.status != Status.Open) revert NotOpen();
        if (block.timestamp < uint256(r.filedAt) + REVIEW_WAIT) revert TooEarly();
        Status outcome = _outcome(r);
        if (outcome == Status.Open) revert NoQuorum();

        r.status = outcome;
        r.closedAt = uint64(block.timestamp);
        SpenderSummary storage s = _summary[r.spender];
        s.open--;
        bool disputed = r.disputer != address(0);
        uint256 held = disputed ? 2 * BOND : BOND;
        totalBonds -= held;
        emit Resolved(id, outcome, r.upholdVotes, r.rejectVotes);

        if (outcome == Status.Upheld) {
            s.upheld++;
            _credit(r.reporter, held, id);
        } else {
            s.rejected++;
            if (disputed) {
                _credit(r.disputer, held, id);
            } else {
                totalBurned += held;
                emit Burned(id, held);
                (bool ok,) = BURN.call{value: held}("");
                if (!ok) revert TransferFailed();
            }
        }
    }

    /// @notice Anyone expires a report that is still open RESOLVE_DEADLINE after filing. Both bonds go back.
    function expire(uint256 id) external nonReentrant {
        Report storage r = _get(id);
        if (r.status != Status.Open) revert NotOpen();
        if (block.timestamp < uint256(r.filedAt) + RESOLVE_DEADLINE) revert NotExpirable();
        r.status = Status.Expired;
        r.closedAt = uint64(block.timestamp);
        SpenderSummary storage s = _summary[r.spender];
        s.open--;
        s.expired++;
        emit ReportExpired(id);
        totalBonds -= BOND;
        _credit(r.reporter, BOND, id);
        if (r.disputer != address(0)) {
            totalBonds -= BOND;
            _credit(r.disputer, BOND, id);
        }
    }

    // ================================================================ reviewers

    /// @notice A founder stakes and becomes an active member at once; anyone else stakes and becomes a candidate.
    function stake() external payable nonReentrant {
        if (msg.value != REVIEWER_STAKE) revert WrongValue();
        Reviewer storage v = reviewers[msg.sender];
        if (v.role == Role.Founder) {
            v.role = Role.Member;
            v.activeFrom = uint64(block.timestamp);
            v.epoch++;
            memberCount++;
            emit ReviewerStaked(msg.sender, Role.Member, v.activeFrom);
        } else if (v.role == Role.None || v.role == Role.Gone) {
            if (v.role == Role.None) _reviewerList.push(msg.sender);
            v.role = Role.Candidate;
            v.activeFrom = 0;
            v.exitAt = 0;
            v.epoch++;
            v.admitVotes = 0;
            v.removeVotes = 0;
            emit ReviewerStaked(msg.sender, Role.Candidate, 0);
        } else {
            revert WrongRole();
        }
        totalStakes += msg.value;
    }

    /// @notice A candidate takes the application back; the stake is credited.
    function withdrawApplication() external nonReentrant {
        Reviewer storage v = reviewers[msg.sender];
        if (v.role != Role.Candidate) revert WrongRole();
        v.role = Role.Gone;
        v.epoch++;
        totalStakes -= REVIEWER_STAKE;
        emit ApplicationWithdrawn(msg.sender);
        _credit(msg.sender, REVIEWER_STAKE, type(uint256).max);
    }

    /// @notice An active reviewer votes to admit a candidate. At QUORUM votes the candidate becomes a member, active after ACTIVATION_DELAY.
    function voteAdmit(address candidate) external {
        if (!isActiveReviewer(msg.sender)) revert NotActiveReviewer();
        Reviewer storage v = reviewers[candidate];
        if (v.role != Role.Candidate) revert WrongRole();
        if (_admitVoted[candidate][v.epoch][msg.sender]) revert AlreadyVoted();
        _admitVoted[candidate][v.epoch][msg.sender] = true;
        v.admitVotes++;
        emit AdmitVote(candidate, msg.sender, v.admitVotes);
        if (v.admitVotes >= QUORUM) {
            v.role = Role.Member;
            v.activeFrom = uint64(block.timestamp) + ACTIVATION_DELAY;
            v.epoch++;
            v.removeVotes = 0;
            memberCount++;
            emit ReviewerAdmitted(candidate, v.activeFrom);
        }
    }

    /// @notice An active reviewer votes to remove a member (not themselves). At QUORUM votes the member starts leaving.
    function voteRemove(address member) external {
        if (!isActiveReviewer(msg.sender)) revert NotActiveReviewer();
        if (member == msg.sender) revert PartyCannotVote();
        Reviewer storage v = reviewers[member];
        if (v.role != Role.Member) revert WrongRole();
        if (_removeVoted[member][v.epoch][msg.sender]) revert AlreadyVoted();
        _removeVoted[member][v.epoch][msg.sender] = true;
        v.removeVotes++;
        emit RemoveVote(member, msg.sender, v.removeVotes);
        if (v.removeVotes >= QUORUM) _startLeaving(member, v, true);
    }

    /// @notice A member stops reviewing. The stake is credited after EXIT_DELAY via finishExit.
    function leave() external {
        Reviewer storage v = reviewers[msg.sender];
        if (v.role != Role.Member) revert WrongRole();
        _startLeaving(msg.sender, v, false);
    }

    /// @notice Anyone completes a reviewer's exit once EXIT_DELAY has passed; the stake is credited to the reviewer.
    function finishExit(address reviewer) external nonReentrant {
        Reviewer storage v = reviewers[reviewer];
        if (v.role != Role.Leaving) revert WrongRole();
        if (block.timestamp < v.exitAt) revert TooEarly();
        v.role = Role.Gone;
        v.epoch++;
        totalStakes -= REVIEWER_STAKE;
        emit ReviewerGone(reviewer);
        _credit(reviewer, REVIEWER_STAKE, type(uint256).max);
    }

    // ================================================================ money

    /// @notice Withdraw everything credited to the caller.
    function withdraw() external nonReentrant {
        uint256 amount = credit[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        credit[msg.sender] = 0;
        totalCredit -= amount;
        emit Withdrawn(msg.sender, amount);
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ================================================================ views

    function isActiveReviewer(address a) public view returns (bool) {
        Reviewer storage v = reviewers[a];
        return v.role == Role.Member && v.activeFrom <= block.timestamp;
    }

    function reportCount() external view returns (uint256) {
        return _reports.length;
    }

    function getReport(uint256 id) external view returns (Report memory) {
        return _get(id);
    }

    /// @notice Counts per status for a spender. Never reverts, so a page can ask about any address.
    function spenderSummary(address spender) external view returns (SpenderSummary memory) {
        return _summary[spender];
    }

    /// @notice Report ids about a spender, newest last, paged.
    function reportIdsOf(address spender, uint256 offset, uint256 limit) external view returns (uint256[] memory ids) {
        uint256[] storage all = _bySpender[spender];
        if (offset >= all.length) return new uint256[](0);
        uint256 end = offset + limit > all.length ? all.length : offset + limit;
        ids = new uint256[](end - offset);
        for (uint256 i = offset; i < end; i++) ids[i - offset] = all[i];
    }

    function reviewerCount() external view returns (uint256) {
        return _reviewerList.length;
    }

    function reviewerAt(uint256 i) external view returns (address) {
        return _reviewerList[i];
    }

    /// @notice What resolve() would decide now: Open means "no quorum yet".
    function outcomeOf(uint256 id) external view returns (Status) {
        return _outcome(_get(id));
    }

    /// @notice Why report() with this value and these arguments would fail (0 = it would go through).
    function previewReport(uint256 value, address spender, bytes32 evidenceTx) external view returns (uint256 reasons) {
        if (value != BOND) reasons |= R_WRONG_VALUE;
        if (spender == address(0)) reasons |= R_ZERO_SPENDER;
        if (evidenceTx == bytes32(0)) reasons |= R_ZERO_EVIDENCE;
    }

    /// @notice Why dispute(id) from `from` would fail (0 = it would go through).
    function previewDispute(address from, uint256 value, uint256 id) external view returns (uint256 reasons) {
        if (value != BOND) reasons |= R_WRONG_VALUE;
        if (id >= _reports.length) return reasons | R_UNKNOWN_REPORT;
        Report storage r = _reports[id];
        if (r.status != Status.Open) reasons |= R_NOT_OPEN;
        if (r.disputer != address(0)) reasons |= R_ALREADY_DISPUTED;
        if (block.timestamp >= uint256(r.filedAt) + REVIEW_WAIT) reasons |= R_WINDOW_CLOSED;
        if (from == r.reporter) reasons |= R_SELF;
    }

    /// @notice Why vote(id, …) from `from` would fail (0 = it would go through).
    function previewVote(address from, uint256 id) external view returns (uint256 reasons) {
        if (id >= _reports.length) return R_UNKNOWN_REPORT;
        Report storage r = _reports[id];
        if (r.status != Status.Open) reasons |= R_NOT_OPEN;
        if (!isActiveReviewer(from)) reasons |= R_NOT_REVIEWER;
        if (from == r.reporter || from == r.disputer) reasons |= R_PARTY;
        if (hasVoted[id][from]) reasons |= R_ALREADY_VOTED;
    }

    /// @notice Why resolve(id) would fail now (0 = it would go through).
    function previewResolve(uint256 id) external view returns (uint256 reasons) {
        if (id >= _reports.length) return R_UNKNOWN_REPORT;
        Report storage r = _reports[id];
        if (r.status != Status.Open) return R_NOT_OPEN;
        if (block.timestamp < uint256(r.filedAt) + REVIEW_WAIT) reasons |= R_TOO_EARLY;
        if (_outcome(r) == Status.Open) reasons |= R_NO_QUORUM;
    }

    // ================================================================ internal

    function _get(uint256 id) private view returns (Report storage) {
        if (id >= _reports.length) revert UnknownReport();
        return _reports[id];
    }

    function _outcome(Report storage r) private view returns (Status) {
        if (r.upholdVotes >= QUORUM && r.upholdVotes > r.rejectVotes) return Status.Upheld;
        if (r.rejectVotes >= QUORUM && r.rejectVotes > r.upholdVotes) return Status.Rejected;
        return Status.Open;
    }

    function _startLeaving(address who, Reviewer storage v, bool removed) private {
        v.role = Role.Leaving;
        v.exitAt = uint64(block.timestamp) + EXIT_DELAY;
        v.epoch++;
        memberCount--;
        emit ReviewerLeaving(who, v.exitAt, removed);
    }

    function _credit(address to, uint256 amount, uint256 reportId) private {
        credit[to] += amount;
        totalCredit += amount;
        emit Credited(to, amount, reportId);
    }
}
