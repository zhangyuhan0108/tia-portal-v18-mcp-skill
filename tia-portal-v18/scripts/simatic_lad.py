# -*- coding: utf-8 -*-
"""Minimal SimaticML LAD (FlgNet v4 / TIA V18) generator helpers."""

from xml.sax.saxutils import escape as xesc

NS_FLG = "http://www.siemens.com/automation/Openness/SW/NetworkSource/FlgNet/v4"
NS_IF = "http://www.siemens.com/automation/Openness/SW/Interface/v5"


class Net:
    def __init__(self):
        self.parts = []
        self.wires = []
        self.uid = 20
        self._last_powerrail = False

    def nu(self):
        self.uid += 1
        return self.uid

    # ---------- access ----------
    def acc(self, name, scope="GlobalVariable", components=None):
        u = self.nu()
        if components:
            comps = components
        elif scope == "GlobalVariable" and "." in name:
            comps = name.split(".")
        else:
            comps = [name]
        inner = "".join('<Component Name="%s" />' % xesc(c) for c in comps)
        self.parts.append('<Access Scope="%s" UId="%d"><Symbol>%s</Symbol></Access>' % (scope, u, inner))
        return u

    def lit(self, value):
        u = self.nu()
        self.parts.append(
            '<Access Scope="LiteralConstant" UId="%d"><Constant><ConstantValue>%s</ConstantValue></Constant></Access>'
            % (u, xesc(str(value)))
        )
        return u

    def tlit(self, value):
        u = self.nu()
        self.parts.append(
            '<Access Scope="TypedConstant" UId="%d"><Constant><ConstantValue>%s</ConstantValue></Constant></Access>'
            % (u, xesc(str(value)))
        )
        return u

    # ---------- parts ----------
    def contact(self, operand_acc, neg=False):
        u = self.nu()
        inner = '<Negated Name="operand" />' if neg else ""
        self.parts.append('<Part Name="Contact" UId="%d">%s</Part>' % (u, inner))
        self.wrap_ident(operand_acc, u, "operand")
        return u

    def pbox(self, bit_acc):
        u = self.nu()
        self.parts.append('<Part Name="PBox" UId="%d" />' % u)
        self.wrap_ident(bit_acc, u, "bit")
        return u

    def coil(self, operand_acc, kind="Coil"):
        u = self.nu()
        self.parts.append('<Part Name="%s" UId="%d" />' % (kind, u))
        self.wrap_ident(operand_acc, u, "operand")
        return u

    def logic_o(self, card):
        u = self.nu()
        self.parts.append(
            '<Part Name="O" UId="%d"><TemplateValue Name="Card" Type="Cardinality">%d</TemplateValue></Part>'
            % (u, card)
        )
        return u

    def compare(self, kind, srctype, in1_acc, in2_acc):
        """kind: Eq Ne Gt Ge Lt Le; returns part uid (pins pre/in1/in2/out)."""
        u = self.nu()
        self.parts.append(
            '<Part Name="%s" UId="%d"><TemplateValue Name="SrcType" Type="Type">%s</TemplateValue></Part>'
            % (kind, u, srctype)
        )
        self.wrap_ident(in1_acc, u, "in1")
        self.wrap_ident(in2_acc, u, "in2")
        return u

    def arith(self, kind, srctype, in1_acc, in2_acc, out_acc, card=None, disabled_eno=True):
        """kind: Add Sub Mul Div; pins en,in1,in2,out."""
        u = self.nu()
        tv = '<TemplateValue Name="SrcType" Type="Type">%s</TemplateValue>' % srctype
        if card:
            tv += '<TemplateValue Name="Card" Type="Cardinality">%d</TemplateValue>' % card
        de = ' DisabledENO="true"' if disabled_eno else ""
        self.parts.append('<Part Name="%s" UId="%d"%s>%s</Part>' % (kind, u, de, tv))
        self.wrap_ident(in1_acc, u, "in1")
        self.wrap_ident(in2_acc, u, "in2")
        self.wrap_out(out_acc, u, "out")
        return u

    def convert(self, srctype, desttype, in_acc, out_acc):
        u = self.nu()
        tv = '<TemplateValue Name="SrcType" Type="Type">%s</TemplateValue>' % srctype
        tv += '<TemplateValue Name="DestType" Type="Type">%s</TemplateValue>' % desttype
        self.parts.append('<Part Name="Convert" UId="%d" DisabledENO="true">%s</Part>' % (u, tv))
        self.wrap_ident(in_acc, u, "in")
        self.wrap_out(out_acc, u, "out")
        return u

    def move(self, in_acc, out_acc):
        u = self.nu()
        self.parts.append(
            '<Part Name="Move" UId="%d" DisabledENO="true"><TemplateValue Name="Card" Type="Cardinality">1</TemplateValue></Part>'
            % u
        )
        self.wrap_ident(in_acc, u, "in")
        self.wrap_out(out_acc, u, "out1")
        return u

    def ton(self, inst_components, pt_access):
        u = self.nu()
        iu = self.nu()
        comps = "".join('<Component Name="%s" />' % xesc(c) for c in inst_components)
        self.parts.append(
            '<Part Name="TON" Version="1.0" UId="%d"><Instance Scope="LocalVariable" UId="%d">%s</Instance>'
            '<TemplateValue Name="time_type" Type="Type">Time</TemplateValue></Part>' % (u, iu, comps)
        )
        self.wrap_ident(pt_access, u, "PT")
        return u

    def call(self, name, blocktype, instance_components=None):
        u = self.nu()
        inst = ""
        if instance_components:
            iu = self.nu()
            comps = "".join('<Component Name="%s" />' % xesc(c) for c in instance_components)
            inst = '<Instance Scope="GlobalVariable" UId="%d">%s</Instance>' % (iu, comps)
        self.parts.append(
            '<Call UId="%d"><CallInfo Name="%s" BlockType="%s">%s</CallInfo></Call>' % (u, xesc(name), blocktype, inst)
        )
        return u

    # ---------- wires ----------
    def wire(self, *ends):
        u = self.nu()
        body = ""
        for e in ends:
            if e[0] == "P":
                body += "<Powerrail />"
            elif e[0] == "N":
                body += '<NameCon UId="%d" Name="%s" />' % (e[1], e[2])
            elif e[0] == "I":
                body += '<IdentCon UId="%d" />' % e[1]
            elif e[0] == "OC":
                body += '<OpenCon UId="%d" />' % self.nu()
            else:
                raise ValueError(e)
        self.wires.append('<Wire UId="%d">%s</Wire>' % (u, body))

    def wrap_ident(self, acc, part, pin):
        self.wire(("I", acc), ("N", part, pin))

    def wrap_out(self, acc, part, pin):
        self.wire(("N", part, pin), ("I", acc))

    # ---------- xml ----------
    def xml(self):
        return "<FlgNet xmlns=\"%s\"><Parts>%s</Parts><Wires>%s</Wires></FlgNet>" % (
            NS_FLG,
            "".join(self.parts),
            "".join(self.wires),
        )


def block_xml_fb(name, number, networks, static_members=None, temp_members=None, comment=""):
    """networks: list of (title, Net)"""
    statics = ""
    for m in static_members or []:
        if isinstance(m, tuple) and len(m) == 2 and m[1] == "TONT":
            statics += '<Member Name="%s" Datatype="TON_TIME" Version="1.0" />' % m[0]
        else:
            statics += '<Member Name="%s" Datatype="%s" />' % (m[0], m[1])
    temps = "".join('<Member Name="%s" Datatype="%s" />' % (m[0], m[1]) for m in (temp_members or []))
    cu = []
    oid = 100
    for title, net in networks:
        oid += 10
        cu.append(
            '<SW.Blocks.CompileUnit ID="%d" CompositionName="CompileUnits"><AttributeList><NetworkSource>%s</NetworkSource>'
            '<ProgrammingLanguage>LAD</ProgrammingLanguage></AttributeList>'
            '<ObjectList><MultilingualText ID="%d" CompositionName="Title"><ObjectList>'
            '<MultilingualTextItem ID="%d" CompositionName="Items"><AttributeList><Culture>zh-CN</Culture><Text>%s</Text></AttributeList></MultilingualTextItem>'
            '</ObjectList></MultilingualText></ObjectList></SW.Blocks.CompileUnit>'
            % (oid, net.xml(), oid + 1, oid + 2, xesc(title))
        )
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n<Document><Engineering version="V18" />'
        '<SW.Blocks.FB ID="0"><AttributeList><Interface><Sections xmlns="%s">'
        '<Section Name="Input" /><Section Name="Output" /><Section Name="InOut" />'
        '<Section Name="Static">%s</Section><Section Name="Temp">%s</Section><Section Name="Constant" />'
        '</Sections></Interface><MemoryLayout>Optimized</MemoryLayout><Name>%s</Name><Namespace />'
        '<Number>%d</Number><ProgrammingLanguage>LAD</ProgrammingLanguage><SetENOAutomatically>false</SetENOAutomatically>'
        '</AttributeList><ObjectList>'
        '<MultilingualText ID="1" CompositionName="Comment"><ObjectList>'
        '<MultilingualTextItem ID="2" CompositionName="Items"><AttributeList><Culture>zh-CN</Culture><Text>%s</Text></AttributeList></MultilingualTextItem>'
        '</ObjectList></MultilingualText>%s</ObjectList></SW.Blocks.FB></Document>'
        % (NS_IF, statics, temps, xesc(name), number, xesc(comment), "".join(cu))
    )


def block_xml_ob(name, number, networks, temp_members=None, comment=""):
    temps = "".join('<Member Name="%s" Datatype="%s" />' % (m[0], m[1]) for m in (temp_members or []))
    cu = []
    oid = 100
    for title, net in networks:
        oid += 10
        cu.append(
            '<SW.Blocks.CompileUnit ID="%d" CompositionName="CompileUnits"><AttributeList><NetworkSource>%s</NetworkSource>'
            '<ProgrammingLanguage>LAD</ProgrammingLanguage></AttributeList>'
            '<ObjectList><MultilingualText ID="%d" CompositionName="Title"><ObjectList>'
            '<MultilingualTextItem ID="%d" CompositionName="Items"><AttributeList><Culture>zh-CN</Culture><Text>%s</Text></AttributeList></MultilingualTextItem>'
            '</ObjectList></MultilingualText></ObjectList></SW.Blocks.CompileUnit>'
            % (oid, net.xml(), oid + 1, oid + 2, xesc(title))
        )
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n<Document><Engineering version="V18" />'
        '<SW.Blocks.OB ID="0"><AttributeList><Interface><Sections xmlns="%s">'
        '<Section Name="Temp">%s</Section><Section Name="Constant" /></Sections></Interface>'
        '<MemoryLayout>Optimized</MemoryLayout><Name>%s</Name><Namespace /><Number>%d</Number>'
        '<ProgrammingLanguage>LAD</ProgrammingLanguage><SecondaryType>ProgramCycle</SecondaryType><SetENOAutomatically>false</SetENOAutomatically>'
        '</AttributeList><ObjectList>'
        '<MultilingualText ID="1" CompositionName="Comment"><ObjectList>'
        '<MultilingualTextItem ID="2" CompositionName="Items"><AttributeList><Culture>zh-CN</Culture><Text>%s</Text></AttributeList></MultilingualTextItem>'
        '</ObjectList></MultilingualText>%s</ObjectList></SW.Blocks.OB></Document>'
        % (NS_IF, temps, xesc(name), number, xesc(comment), "".join(cu))
    )


# ------------------------------------------------------------------ high-level helpers
G, L = "GlobalVariable", "LocalVariable"


def make_elem(n, sp):
    """Create a contact/compare element from ("NO"|"NC", name, scope) or ("CMP", kind, srctype, left, right).
    Returns (part_uid, input_pin, output_pin)."""
    kind = sp[0]
    if kind in ("NO", "NC"):
        _, name, scope = sp
        p = n.contact(n.acc(name, scope), neg=(kind == "NC"))
        return p, "in", "out"
    if kind == "CMP":
        _, ck, srctype, left, right = sp
        p = n.compare(ck, srctype, _operand(n, left), _operand(n, right))
        return p, "pre", "out"
    raise ValueError(sp)


def _operand(n, o):
    if o[0] == "V":
        return n.acc(o[1], o[2] if len(o) > 2 else G)
    if o[0] == "C":
        return n.lit(o[1])
    if o[0] == "T":
        return n.tlit(o[1])
    raise ValueError(o)


def chain(n, specs, start=None):
    """Series chain of contacts/compares; wires from powerrail (or from start). Returns (uid, out_pin)."""
    prev = prev_pin = None
    for sp in specs:
        p, inp_pin, out_pin = make_elem(n, sp)
        if prev is None:
            if start is None:
                n.wire(("P",), ("N", p, inp_pin))
            else:
                n.wire(("N", start[0], start[1]), ("N", p, inp_pin))
        else:
            n.wire(("N", prev, prev_pin), ("N", p, inp_pin))
        prev, prev_pin = p, out_pin
    return prev, prev_pin


def coils(n, src, specs):
    """Fan out one logic result `src=(uid,pin)` to multiple coils [("Coil"|"SCoil"|"RCoil", name, scope)]."""
    dsts = [("N", src[0], src[1])]
    for kind, name, scope in specs:
        c = n.coil(n.acc(name, scope), kind)
        dsts.append(("N", c, "in"))
    n.wire(*dsts)


def parallel_or(n, branches, out_specs=None):
    """Parallel OR branches (each branch = series chain of specs) merged by one O element.
    One network may contain only ONE powerrail and ONE O element!"""
    firsts, outs = [], []
    for br in branches:
        prev = prev_pin = None
        for sp in br:
            p, inp_pin, out_pin = make_elem(n, sp)
            if prev is None:
                firsts.append((p, inp_pin))
            else:
                n.wire(("N", prev, prev_pin), ("N", p, inp_pin))
            prev, prev_pin = p, out_pin
        outs.append((prev, prev_pin))
    n.wire(("P",), *[("N", u, pin) for u, pin in firsts])
    o = n.logic_o(len(outs))
    for i, (u, pin) in enumerate(outs, start=1):
        n.wire(("N", u, pin), ("N", o, "in%d" % i))
    if out_specs:
        coils(n, (o, "out"), out_specs)
    return o, "out"
