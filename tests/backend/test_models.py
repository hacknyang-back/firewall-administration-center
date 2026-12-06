import pytest
from pydantic import ValidationError

from fac.defaults import DEFAULT_CONFIG, default_config
from fac.models import AddressObject, FacConfig, NatRule, ServiceObject


def test_default_config_valid():
    cfg = default_config()
    assert [p.id for p in cfg.policies] == [10, 20, 30, 90]


@pytest.mark.parametrize("bad", [
    {"name": "1bad", "type": "host", "value": ["10.0.0.1"]},
    {"name": "X", "type": "host", "value": ["10.0.0.0/24x"]},
    {"name": "X", "type": "range", "value": ["10.0.0.9-10.0.0.1"]},
    {"name": "X", "type": "network", "value": []},
])
def test_address_validation(bad):
    with pytest.raises(ValidationError):
        AddressObject.model_validate(bad)


def test_service_ports():
    ServiceObject(name="OK", protocol="tcp", ports=["1-1024", "8080"])
    for p in (["0"], ["70000"], ["90-80"], ["abc"]):
        with pytest.raises(ValidationError):
            ServiceObject(name="X", protocol="tcp", ports=p)


def test_nat_requires_target():
    with pytest.raises(ValidationError):
        NatRule(id=1, name="x", type="dnat")
    with pytest.raises(ValidationError):  # port translation without protocol
        NatRule(id=1, name="x", type="dnat", to_address="10.0.0.1", to_port=80)


def test_cross_reference_errors():
    d = dict(DEFAULT_CONFIG)
    d["policies"] = DEFAULT_CONFIG["policies"] + [
        {"id": 10, "name": "dup", "src_zone": "NOPE", "src": ["MISSING"], "service": ["NOSVC"]}]
    with pytest.raises(ValidationError) as e:
        FacConfig.model_validate(d)
    msg = str(e.value)
    assert "duplicate policy ids" in msg and "unknown zone NOPE" in msg
    assert "unknown address MISSING" in msg and "unknown service NOSVC" in msg


def test_interface_in_two_zones():
    d = dict(DEFAULT_CONFIG)
    d["zones"] = DEFAULT_CONFIG["zones"] + [{"name": "X", "interfaces": ["ens33"]}]
    with pytest.raises(ValidationError):
        FacConfig.model_validate(d)
