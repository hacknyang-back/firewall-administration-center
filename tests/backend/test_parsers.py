import json

from fac.engine.capture import parse_tcpdump_line
from fac.engine.ids import parse_eve
from fac.engine.system import parse_conntrack, parse_fw_log, parse_nft_counters, parse_proc_net_dev

CT = """ipv4     2 tcp      6 117 TIME_WAIT src=203.0.113.50 dst=203.0.113.1 sport=47934 dport=80 packets=6 bytes=400 src=172.16.10.10 dst=203.0.113.50 sport=8080 dport=47934 packets=4 bytes=300 [ASSURED] mark=0 use=1
ipv4     2 udp      17 25 src=192.168.10.10 dst=203.0.113.50 sport=5000 dport=53 [UNREPLIED] src=203.0.113.50 dst=203.0.113.1 sport=53 dport=5000 mark=0 use=1
icmp     1 29 src=192.168.10.10 dst=172.16.10.10 type=8 code=0 id=7 src=172.16.10.10 dst=192.168.10.10 type=0 code=0 id=7 mark=0 use=1
conntrack v1.4.8 (conntrack-tools): 3 flow entries have been shown."""


def test_parse_conntrack():
    s = parse_conntrack(CT)
    assert len(s) == 3
    assert s[0]["dnat"] and not s[0]["snat"] and s[0]["state"] == "TIME_WAIT" and s[0]["packets"] == 10
    assert s[1]["snat"] and s[1]["unreplied"] and s[1]["proto"] == "udp"
    assert s[2]["proto"] == "icmp" and not s[2]["snat"] and not s[2]["dnat"]


def test_parse_counters():
    js = {"nftables": [{"metainfo": {}},
                       {"rule": {"chain": "forward", "handle": 5, "comment": "fac:pol:10",
                                 "expr": [{"counter": {"packets": 3, "bytes": 180}}, {"accept": None}]}},
                       {"rule": {"chain": "forward", "handle": 6, "comment": "fac:pol:10",
                                 "expr": [{"counter": {"packets": 2, "bytes": 100}}]}}]}
    c = parse_nft_counters(json.dumps(js))
    assert c["fac:pol:10"] == {"packets": 5, "bytes": 280, "chain": "forward", "rules": 2}


def test_parse_fw_log():
    line = ("2026-12-05T08:00:00+0000 vm kernel: FAC:P90:D IN=ens35 OUT=ens34 MAC=aa SRC=172.16.10.10 "
            "DST=192.168.10.10 LEN=84 TOS=0x00 PROTO=ICMP TYPE=8 CODE=0")
    e = parse_fw_log([line, "unrelated"])
    assert len(e) == 1 and e[0]["policy_id"] == 90 and e[0]["action"] == "drop" and e[0]["src"] == "172.16.10.10"


def test_proc_net_dev():
    txt = ("Inter-|   Receive |  Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n"
           "  eth0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n")
    d = parse_proc_net_dev(txt)
    assert d["eth0"]["rx_bytes"] == 1000 and d["eth0"]["tx_packets"] == 20


def test_tcpdump_line():
    p = parse_tcpdump_line("1733385600.123456 IP 192.168.10.10.40000 > 203.0.113.50.80: Flags [S], seq 1, win 64240, length 0")
    assert p["src"] == "192.168.10.10" and p["dport"] == "80" and p["flags"] == "S" and p["proto"] == "tcp"


def test_parse_eve():
    lines = [json.dumps({"event_type": "alert", "timestamp": "t", "src_ip": "1.2.3.4", "dest_ip": "5.6.7.8",
                         "alert": {"signature_id": 1, "signature": "ET TEST", "severity": 2, "action": "allowed"}}),
             json.dumps({"event_type": "flow"}), "garbage"]
    a = parse_eve(lines)
    assert len(a) == 1 and a[0]["signature"] == "ET TEST"
