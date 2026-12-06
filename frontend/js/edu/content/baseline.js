/* Lab baseline = backend/fac/defaults.py DEFAULT_CONFIG (factory WAN/LAN/DMZ layout).
 * Labs load it only when the candidate config differs, and restore the
 * learner's own snapshot afterwards. */
export const BASELINE = {
  "version": 1,
  "settings": {
    "hostname": "fac-vm",
    "default_forward_policy": "drop",
    "allow_mgmt_ports": [
      22,
      8443
    ]
  },
  "zones": [
    {
      "name": "WAN",
      "role": "wan",
      "interfaces": [
        "ens33"
      ],
      "description": "Internet uplink (VMware NAT)"
    },
    {
      "name": "LAN",
      "role": "lan",
      "interfaces": [
        "ens34"
      ],
      "description": "Internal clients"
    },
    {
      "name": "DMZ",
      "role": "dmz",
      "interfaces": [
        "ens35"
      ],
      "description": "Public servers"
    }
  ],
  "interfaces": [],
  "addresses": [
    {
      "name": "LAN_NET",
      "type": "network",
      "value": [
        "192.168.10.0/24"
      ],
      "description": "LAN subnet"
    },
    {
      "name": "DMZ_NET",
      "type": "network",
      "value": [
        "172.16.10.0/24"
      ],
      "description": "DMZ subnet"
    },
    {
      "name": "WEB_SRV",
      "type": "host",
      "value": [
        "172.16.10.10"
      ],
      "description": "DMZ web server"
    },
    {
      "name": "RFC1918",
      "type": "network",
      "value": [
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16"
      ],
      "description": "Private ranges"
    }
  ],
  "services": [
    {
      "name": "HTTP",
      "protocol": "tcp",
      "ports": [
        "80"
      ]
    },
    {
      "name": "HTTPS",
      "protocol": "tcp",
      "ports": [
        "443"
      ]
    },
    {
      "name": "DNS",
      "protocol": "udp",
      "ports": [
        "53"
      ]
    },
    {
      "name": "DNS_TCP",
      "protocol": "tcp",
      "ports": [
        "53"
      ]
    },
    {
      "name": "SSH",
      "protocol": "tcp",
      "ports": [
        "22"
      ]
    },
    {
      "name": "PING",
      "protocol": "icmp",
      "ports": []
    },
    {
      "name": "WEB_ALT",
      "protocol": "tcp",
      "ports": [
        "8080"
      ]
    }
  ],
  "policies": [
    {
      "id": 10,
      "name": "LAN-to-Internet-Web",
      "src_zone": "LAN",
      "dst_zone": "WAN",
      "src": [
        "LAN_NET"
      ],
      "dst": [
        "any"
      ],
      "service": [
        "HTTP",
        "HTTPS",
        "DNS",
        "DNS_TCP",
        "PING"
      ],
      "action": "accept",
      "log": false,
      "comment": "Clients may browse the web"
    },
    {
      "id": 20,
      "name": "LAN-to-DMZ-Admin",
      "src_zone": "LAN",
      "dst_zone": "DMZ",
      "src": [
        "LAN_NET"
      ],
      "dst": [
        "DMZ_NET"
      ],
      "service": [
        "SSH",
        "HTTP",
        "WEB_ALT",
        "PING"
      ],
      "action": "accept"
    },
    {
      "id": 30,
      "name": "Internet-to-Web",
      "src_zone": "WAN",
      "dst_zone": "DMZ",
      "src": [
        "any"
      ],
      "dst": [
        "WEB_SRV"
      ],
      "service": [
        "WEB_ALT"
      ],
      "action": "accept",
      "log": true,
      "comment": "Published by DNAT rule 100"
    },
    {
      "id": 90,
      "name": "DMZ-to-LAN-Deny",
      "src_zone": "DMZ",
      "dst_zone": "LAN",
      "src": [
        "any"
      ],
      "dst": [
        "any"
      ],
      "service": [
        "any"
      ],
      "action": "drop",
      "log": true,
      "comment": "DMZ must never reach LAN"
    }
  ],
  "nat": [
    {
      "id": 100,
      "name": "Publish-Web",
      "type": "dnat",
      "in_interface": "ens33",
      "protocol": "tcp",
      "dport": "80",
      "to_address": "172.16.10.10",
      "to_port": 8080
    },
    {
      "id": 200,
      "name": "Outbound-Masquerade",
      "type": "masquerade",
      "out_interface": "ens33",
      "src": "RFC1918"
    }
  ],
  "routes": []
};
