# -*- coding: utf-8 -*-
"""Generate TIA Portal V18 HMI tag table XML (Hmi.Tag.TagTable).

Verified against real TIA V18 exports / imports:
- Bool tag: Coding=Binary, Length=1, HmiDataType=DataType=Bool
- Real tag: Coding=IEEE754Float, Length=4, HmiDataType=DataType=Real
  (do NOT use Coding=Binary for Real; there is no HMI data type named "Float")
- Connection name must be an existing integrated HMI connection in the project.
- Controller tag can be a PLC symbolic name ("rSpeed") or a DB member
  ("DB_Param.rLoadSP").
- Import with: hmi.TagFolder.TagTables.Import(FileInfo, ImportOptions.Override)
  (whole table is replaced).
"""
import itertools

_idc = itertools.count(1)


def nid():
    return format(next(_idc), "X")


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def mtext(comp, indent):
    pad = " " * indent
    a, b = nid(), nid()
    return (
        f'{pad}<MultilingualText ID="{a}" CompositionName="{comp}">\n'
        f'{pad}  <ObjectList>\n'
        f'{pad}    <MultilingualTextItem ID="{b}" CompositionName="Items">\n'
        f'{pad}      <AttributeList>\n'
        f'{pad}        <Culture>zh-CN</Culture>\n'
        f'{pad}        <Text />\n'
        f'{pad}      </AttributeList>\n'
        f'{pad}    </MultilingualTextItem>\n'
        f'{pad}  </ObjectList>\n'
        f'{pad}</MultilingualText>'
    )


def tag_xml(name, controller_tag, dtype="Bool", connection="HMI_连接_1"):
    """One Hmi.Tag.Tag element. dtype: 'Bool' or 'Real'."""
    if dtype not in ("Bool", "Real"):
        raise ValueError("dtype must be Bool or Real")
    tid = nid()
    pad = " " * 8
    coding = "Binary" if dtype == "Bool" else "IEEE754Float"
    length = 1 if dtype == "Bool" else 4
    return (
        f'{pad}<Hmi.Tag.Tag ID="{tid}" CompositionName="Tags">\n'
        f'{pad}  <AttributeList>\n'
        f'{pad}    <AcquisitionTriggerMode>Visible</AcquisitionTriggerMode>\n'
        f'{pad}    <AddressAccessMode>Symbolic</AddressAccessMode>\n'
        f'{pad}    <Coding>{coding}</Coding>\n'
        f'{pad}    <ConfirmationType>None</ConfirmationType>\n'
        f'{pad}    <GmpRelevant>false</GmpRelevant>\n'
        f'{pad}    <JobNumber>0</JobNumber>\n'
        f'{pad}    <Length>{length}</Length>\n'
        f'{pad}    <LinearScaling>false</LinearScaling>\n'
        f'{pad}    <LogicalAddress />\n'
        f'{pad}    <MandatoryCommenting>false</MandatoryCommenting>\n'
        f'{pad}    <Name>{esc(name)}</Name>\n'
        f'{pad}    <Persistency>false</Persistency>\n'
        f'{pad}    <QualityCode>false</QualityCode>\n'
        f'{pad}    <ScalingHmiHigh>100</ScalingHmiHigh>\n'
        f'{pad}    <ScalingHmiLow>0</ScalingHmiLow>\n'
        f'{pad}    <ScalingPlcHigh>10</ScalingPlcHigh>\n'
        f'{pad}    <ScalingPlcLow>0</ScalingPlcLow>\n'
        f'{pad}    <StartValue />\n'
        f'{pad}    <SubstituteValue />\n'
        f'{pad}    <SubstituteValueUsage>None</SubstituteValueUsage>\n'
        f'{pad}    <Synchronization>false</Synchronization>\n'
        f'{pad}    <UpdateMode>ProjectWide</UpdateMode>\n'
        f'{pad}    <UseMultiplexing>false</UseMultiplexing>\n'
        f'{pad}  </AttributeList>\n'
        f'{pad}  <LinkList>\n'
        f'{pad}    <AcquisitionCycle TargetID="@OpenLink">\n'
        f'{pad}      <Name>1 s</Name>\n'
        f'{pad}    </AcquisitionCycle>\n'
        f'{pad}    <Connection TargetID="@OpenLink">\n'
        f'{pad}      <Name>{esc(connection)}</Name>\n'
        f'{pad}    </Connection>\n'
        f'{pad}    <ControllerTag TargetID="@OpenLink">\n'
        f'{pad}      <Name>{esc(controller_tag)}</Name>\n'
        f'{pad}    </ControllerTag>\n'
        f'{pad}    <DataType TargetID="@OpenLink">\n'
        f'{pad}      <Name>{dtype}</Name>\n'
        f'{pad}    </DataType>\n'
        f'{pad}    <HmiDataType TargetID="@OpenLink">\n'
        f'{pad}      <Name>{dtype}</Name>\n'
        f'{pad}    </HmiDataType>\n'
        f'{pad}  </LinkList>\n'
        f'{pad}  <ObjectList>\n'
        + mtext("Comment", 10)
        + "\n"
        + mtext("DisplayName", 10)
        + "\n"
        + mtext("TagValue", 10)
        + "\n"
        + f"{pad}  </ObjectList>\n"
        f"{pad}</Hmi.Tag.Tag>\n"
    )


def tagtable_xml(tags, table_name="HMI_Tags", connection="HMI_连接_1"):
    """tags: iterable of (hmi_name, controller_tag) -> Bool, or (hmi_name, controller_tag, 'Bool'|'Real')."""
    body = ""
    for t in tags:
        if len(t) == 2:
            name, controller_tag = t
            dtype = "Bool"
        else:
            name, controller_tag, dtype = t
        body += tag_xml(name, controller_tag, dtype=dtype, connection=connection)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<Document>\n"
        '  <Engineering version="V18" />\n'
        "  <DocumentInfo>\n"
        "    <Created>2026-12-26T14:00:00.0000000Z</Created>\n"
        "    <ExportSetting>WithDefaults</ExportSetting>\n"
        "    <InstalledProducts>\n"
        "      <Product>\n"
        "        <DisplayName>Totally Integrated Automation Portal</DisplayName>\n"
        "        <DisplayVersion>V18</DisplayVersion>\n"
        "      </Product>\n"
        "      <OptionPackage>\n"
        "        <DisplayName>TIA Portal Openness</DisplayName>\n"
        "        <DisplayVersion>V18</DisplayVersion>\n"
        "      </OptionPackage>\n"
        "    </InstalledProducts>\n"
        "  </DocumentInfo>\n"
        '  <Hmi.Tag.TagTable ID="0">\n'
        "    <AttributeList>\n"
        f"      <Name>{esc(table_name)}</Name>\n"
        "    </AttributeList>\n"
        "    <ObjectList>\n"
        + body
        + "    </ObjectList>\n"
        "  </Hmi.Tag.TagTable>\n"
        "</Document>\n"
    )
