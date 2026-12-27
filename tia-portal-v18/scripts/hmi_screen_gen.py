# -*- coding: utf-8 -*-
"""Verified TIA Portal V18 HMI screen XML generator helpers (TP700 Comfort 800x480).

Components verified importable: TextField, Rectangle, Circle (bool indicator via
RangeAppearanceAnimation), IOField (ProcessValue -> TagConnectionDynamic), Button
(SetBit/ResetBit, SetBitWhileKeyPressed or ActivateScreen navigation events).
Import the XML under Siemens.Engineering.HmiTarget.ScreenFolder.Screens.Import().
"""
import itertools

_idc = itertools.count(1)


def nid():
    return format(next(_idc), 'X')


def esc(s):
    return (str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))


def col(rgb):
    return '%d, %d, %d' % tuple(rgb)


def lighter(rgb, f):
    return tuple(int(c + (255 - c) * f) for c in rgb)


def darker(rgb, f):
    return tuple(int(c * (1 - f)) for c in rgb)


def font_xml(indent, family='宋体', size=14, style='Regular'):
    pad = ' ' * indent
    fi, ic = nid(), nid()
    return (f'{pad}<Hmi.Globalization.MultiLingualFont ID="{fi}" CompositionName="Font">\n'
            f'{pad}  <ObjectList>\n'
            f'{pad}    <Hmi.Globalization.FontItem ID="{ic}" CompositionName="Items">\n'
            f'{pad}      <AttributeList>\n'
            f'{pad}        <Culture>zh-CN</Culture>\n'
            f'{pad}        <FontFamily>{family}</FontFamily>\n'
            f'{pad}        <FontSize>{size}</FontSize>\n'
            f'{pad}        <FontStyle>{style}</FontStyle>\n'
            f'{pad}      </AttributeList>\n'
            f'{pad}    </Hmi.Globalization.FontItem>\n'
            f'{pad}  </ObjectList>\n'
            f'{pad}</Hmi.Globalization.MultiLingualFont>')


def mtext_xml(comp, text, indent):
    pad = ' ' * indent
    mid, iid = nid(), nid()
    if text:
        t = f'{pad}          <Text><body><p>{esc(text)}</p></body></Text>\n'
    else:
        t = f'{pad}          <Text />\n'
    return (f'{pad}<MultilingualText ID="{mid}" CompositionName="{comp}">\n'
            f'{pad}  <ObjectList>\n'
            f'{pad}    <MultilingualTextItem ID="{iid}" CompositionName="Items">\n'
            f'{pad}      <AttributeList>\n'
            f'{pad}        <Culture>zh-CN</Culture>\n'
            + t +
            f'{pad}      </AttributeList>\n'
            f'{pad}    </MultilingualTextItem>\n'
            f'{pad}  </ObjectList>\n'
            f'{pad}</MultilingualText>')


def attrs_xml(d, indent):
    pad = ' ' * indent
    out = []
    for k, v in d.items():
        if v is None:
            out.append(f'{pad}<{k} />')
        else:
            out.append(f'{pad}<{k}>{esc(v)}</{k}>')
    return '\n'.join(out)


def _item(kind, name, at, objects=None, indent=10):
    pad = ' ' * indent
    iid = nid()
    s = [f'{pad}<Hmi.Screen.{kind} ID="{iid}" CompositionName="ScreenItems">']
    s.append(f'{pad}  <AttributeList>')
    s.append(attrs_xml({'ObjectName': name, **at}, indent + 4))
    s.append(f'{pad}  </AttributeList>')
    if objects:
        s.append(f'{pad}  <ObjectList>')
        s.extend(objects)
        s.append(f'{pad}  </ObjectList>')
    s.append(f'{pad}</Hmi.Screen.{kind}>')
    return '\n'.join(s)


# ------------------------------------------------------------------ items
def textfield(name, left, top, width, height, text, font_size=14, bold=False,
              fore=(225, 230, 240), back=(0, 0, 0), transparent=True, border=0,
              halign='Left', valign='Middle'):
    at = {
        'BackColor': col(back),
        'BackFillStyle': 'Transparent' if transparent else 'Solid',
        'BorderBackColor': col((101, 103, 115)),
        'BorderColor': col((71, 73, 87)),
        'BorderWidth': border,
        'BottomMargin': 2,
        'CornerRadius': 3,
        'EdgeStyle': 'Double',
        'FitToLargest': 'true',
        'Flashing': 'None',
        'ForeColor': col(fore),
        'Height': height,
        'HorizontalAlignment': halign,
        'Left': left,
        'LeftMargin': 3,
        'RightMargin': 2,
        'TabIndex': -1,
        'TextOrientation': 'Horizontal',
        'Top': top,
        'TopMargin': 2,
        'UseDesignColorSchema': 'false',
        'VerticalAlignment': valign,
        'Width': width,
    }
    objs = [font_xml(12, size=font_size, style='Bold' if bold else 'Regular'),
            mtext_xml('Text', text, 12)]
    return _item('TextField', name, at, objects=objs)


def rectangle(name, left, top, width, height, back, border=(71, 73, 87), border_width=1):
    at = {
        'BackColor': col(back),
        'BackFillStyle': 'Solid',
        'BorderColor': col(border),
        'BorderWidth': border_width,
        'EdgeStyle': 'Solid',
        'Flashing': 'None',
        'Height': height,
        'Left': left,
        'Top': top,
        'Width': width,
    }
    return _item('Rectangle', name, at)


def circle(name, left, top, size, tag, on_color, off_color=(100, 108, 122), border=(24, 28, 38)):
    """指示灯: 布尔标签为 0 显示 off_color, 为 1 显示 on_color"""
    at = {
        'BackColor': col(off_color),
        'BackFillStyle': 'Solid',
        'BorderColor': col(border),
        'BorderWidth': 1,
        'EdgeStyle': 'Solid',
        'Flashing': 'None',
        'Height': size,
        'Left': left,
        'Radius': size // 2,
        'TabIndex': -1,
        'Top': top,
        'UseDesignColorSchema': 'false',
        'Width': size,
    }
    pad = ' ' * 12
    aid, tid, r0, r1 = nid(), nid(), nid(), nid()
    objs = [
        f'{pad}<Hmi.Dynamic.RangeAppearanceAnimation ID="{aid}" CompositionName="Animations">\n'
        f'{pad}  <AttributeList>\n'
        f'{pad}    <Name>RangeAppearanceAnimation</Name>\n'
        f'{pad}  </AttributeList>\n'
        f'{pad}  <ObjectList>\n'
        f'{pad}    <Hmi.Dynamic.TagElementTrigger ID="{tid}" CompositionName="RangeTag">\n'
        f'{pad}      <LinkList>\n'
        f'{pad}        <Tag TargetID="@OpenLink"><Name>{esc(tag)}</Name></Tag>\n'
        f'{pad}      </LinkList>\n'
        f'{pad}    </Hmi.Dynamic.TagElementTrigger>\n'
        f'{pad}    <Hmi.Dynamic.Range ID="{r0}" CompositionName="RangeValues">\n'
        f'{pad}      <AttributeList>\n'
        f'{pad}        <BackColor>{col(off_color)}</BackColor>\n'
        f'{pad}        <FlashingType>No</FlashingType>\n'
        f'{pad}        <ForeColor>{col(border)}</ForeColor>\n'
        f'{pad}        <LowerLimit>0</LowerLimit>\n'
        f'{pad}        <UpperLimit>0</UpperLimit>\n'
        f'{pad}      </AttributeList>\n'
        f'{pad}    </Hmi.Dynamic.Range>\n'
        f'{pad}    <Hmi.Dynamic.Range ID="{r1}" CompositionName="RangeValues">\n'
        f'{pad}      <AttributeList>\n'
        f'{pad}        <BackColor>{col(on_color)}</BackColor>\n'
        f'{pad}        <FlashingType>No</FlashingType>\n'
        f'{pad}        <ForeColor>{col(border)}</ForeColor>\n'
        f'{pad}        <LowerLimit>1</LowerLimit>\n'
        f'{pad}        <UpperLimit>1</UpperLimit>\n'
        f'{pad}      </AttributeList>\n'
        f'{pad}    </Hmi.Dynamic.Range>\n'
        f'{pad}  </ObjectList>\n'
        f'{pad}</Hmi.Dynamic.RangeAppearanceAnimation>',
    ]
    return _item('Circle', name, at, objects=objs)


def iofield(name, left, top, width, height, tag, fmt='9999', font_size=11, bold=True,
            fore=(255, 215, 90), back=(16, 20, 30), mode='Output', halign='Right'):
    """数值显示框(IOField)，ProcessValue 经 TagConnectionDynamic 绑定到 HMI 变量"""
    at = {
        'AboveUpperLimitColor': col((237, 88, 97)),
        'BackColor': col(back),
        'BackFillStyle': 'Solid',
        'BelowLowerLimitColor': col((241, 161, 44)),
        'BorderBackColor': col((101, 103, 115)),
        'BorderColor': col((71, 73, 87)),
        'BorderWidth': 1,
        'BottomMargin': 2,
        'CornerRadius': 3,
        'DataFormat': 'Decimal',
        'EdgeStyle': 'Double',
        'Enabled': 'true',
        'FieldLength': 6,
        'FitToLargest': 'false',
        'Flashing': 'None',
        'ForeColor': col(fore),
        'FormatPattern': fmt,
        'Height': height,
        'HiddenInput': 'false',
        'HorizontalAlignment': halign,
        'Left': left,
        'LeftMargin': 3,
        'Mode': mode,
        'RightMargin': 2,
        'ShiftDecimalPoint': 0,
        'ShowLeadingZeros': 'false',
        'TabIndex': -1,
        'TextOrientation': 'Horizontal',
        'Top': top,
        'TopMargin': 2,
        'Unit': None,
        'UseDesignColorSchema': 'false',
        'UseTwoHandOperation': 'false',
        'VerticalAlignment': 'Middle',
        'Width': width,
    }
    pad = ' ' * 12
    pid, did = nid(), nid()
    prop = (
        f'{pad}<Hmi.Screen.Property ID="{pid}" CompositionName="Properties">\n'
        f'{pad}  <AttributeList>\n'
        f'{pad}    <Name>ProcessValue</Name>\n'
        f'{pad}  </AttributeList>\n'
        f'{pad}  <ObjectList>\n'
        f'{pad}    <Hmi.Dynamic.TagConnectionDynamic ID="{did}" CompositionName="Dynamic">\n'
        f'{pad}      <AttributeList>\n'
        f'{pad}        <Indirect>false</Indirect>\n'
        f'{pad}      </AttributeList>\n'
        f'{pad}      <LinkList>\n'
        f'{pad}        <Tag TargetID="@OpenLink"><Name>{esc(tag)}</Name></Tag>\n'
        f'{pad}      </LinkList>\n'
        f'{pad}    </Hmi.Dynamic.TagConnectionDynamic>\n'
        f'{pad}  </ObjectList>\n'
        f'{pad}</Hmi.Screen.Property>')
    objs = [font_xml(12, size=font_size, style='Bold' if bold else 'Regular'),
            mtext_xml('HelpText', '', 12), prop]
    return _item('IOField', name, at, objects=objs)


def button(name, left, top, width, height, text, tag=None, font_size=18,
           fore=(255, 255, 255), back=(60, 110, 190), events=None):
    """默认: 按下(Press) 置位 tag, 松开(Release) 复位 tag；events 可显式给 [(事件, 函数, 标签)]"""
    at = {
        'BackColor': col(back),
        'BackFillStyle': 'GradientVertical',
        'BitNumber': 0,
        'BorderBackColor': col(darker(back, 0.45)),
        'BorderColor': col(darker(back, 0.55)),
        'BorderWidth': 2,
        'CornerRadius': 4,
        'CornerStyle': 'Pointed',
        'EdgeStyle': 'Solid',
        'Enabled': 'true',
        'FirstGradientColor': col(lighter(back, 0.28)),
        'FirstGradientOffset': 15,
        'FitToLargest': 'false',
        'Flashing': 'None',
        'FocusColor': col((148, 182, 231)),
        'FocusWidth': 2,
        'ForeColor': col(fore),
        'Height': height,
        'HorizontalAlignment': 'Center',
        'HotKey': 0,
        'Left': left,
        'MiddleGradientColor': col(back),
        'Mode': 'Text',
        'PictureAreaBottomMargin': 0,
        'PictureAreaLeftMargin': 0,
        'PictureAreaRightMargin': 0,
        'PictureAreaTopMargin': 0,
        'SecondGradientColor': col(darker(back, 0.22)),
        'SecondGradientOffset': 15,
        'TabIndex': 1,
        'TextAreaBottomMargin': 0,
        'TextAreaLeftMargin': 0,
        'TextAreaRightMargin': 0,
        'TextAreaTopMargin': 0,
        'TextOrientation': 'Horizontal',
        'Top': top,
        'UseDesignColorSchema': 'false',
        'UseFirstGradient': 'true',
        'UseSecondGradient': 'true',
        'UseTwoHandOperation': 'false',
        'VerticalAlignment': 'Middle',
        'Width': width,
    }
    objs = []
    pad = ' ' * 12
    if events is None:
        events = [('Press', 'SetBit', tag), ('Release', 'ResetBit', tag)] if tag else []
    for ev, func, tag in events:
        if not tag:
            continue
        if func == 'ActivateScreen':
            eid, hid, fid, pa, pb = nid(), nid(), nid(), nid(), nid()
            objs.append(
                f'{pad}<Hmi.Event.Event ID="{eid}" CompositionName="Events">\n'
                f'{pad}  <AttributeList>\n'
                f'{pad}    <Name>{ev}</Name>\n'
                f'{pad}  </AttributeList>\n'
                f'{pad}  <ObjectList>\n'
                f'{pad}    <Hmi.Event.FunctionListEventHandler ID="{hid}" CompositionName="EventHandler">\n'
                f'{pad}      <ObjectList>\n'
                f'{pad}        <Hmi.Event.FunctionListEntry ID="{fid}" CompositionName="FunctionListEntries">\n'
                f'{pad}          <AttributeList>\n'
                f'{pad}            <Name>ActivateScreen</Name>\n'
                f'{pad}            <Type>SystemFunction</Type>\n'
                f'{pad}          </AttributeList>\n'
                f'{pad}          <ObjectList>\n'
                f'{pad}            <Hmi.Event.FunctionListEntryParameter ID="{pa}" CompositionName="Parameters">\n'
                f'{pad}              <AttributeList>\n'
                f'{pad}                <Name>Screen name</Name>\n'
                f'{pad}              </AttributeList>\n'
                f'{pad}              <LinkList>\n'
                f'{pad}                <Value TargetID="@OpenLink">\n'
                f'{pad}                  <Name>{esc(tag)}</Name>\n'
                f'{pad}                </Value>\n'
                f'{pad}              </LinkList>\n'
                f'{pad}            </Hmi.Event.FunctionListEntryParameter>\n'
                f'{pad}            <Hmi.Event.FunctionListEntryParameter ID="{pb}" CompositionName="Parameters">\n'
                f'{pad}              <AttributeList>\n'
                f'{pad}                <Name>Object number</Name>\n'
                f'{pad}                <Value Type="System.Int32">0</Value>\n'
                f'{pad}              </AttributeList>\n'
                f'{pad}            </Hmi.Event.FunctionListEntryParameter>\n'
                f'{pad}          </ObjectList>\n'
                f'{pad}        </Hmi.Event.FunctionListEntry>\n'
                f'{pad}      </ObjectList>\n'
                f'{pad}    </Hmi.Event.FunctionListEventHandler>\n'
                f'{pad}  </ObjectList>\n'
                f'{pad}</Hmi.Event.Event>')
            continue
        eid, hid, fid, pid = nid(), nid(), nid(), nid()
        objs.append(
            f'{pad}<Hmi.Event.Event ID="{eid}" CompositionName="Events">\n'
            f'{pad}  <AttributeList>\n'
            f'{pad}    <Name>{ev}</Name>\n'
            f'{pad}  </AttributeList>\n'
            f'{pad}  <ObjectList>\n'
            f'{pad}    <Hmi.Event.FunctionListEventHandler ID="{hid}" CompositionName="EventHandler">\n'
            f'{pad}      <ObjectList>\n'
            f'{pad}        <Hmi.Event.FunctionListEntry ID="{fid}" CompositionName="FunctionListEntries">\n'
            f'{pad}          <AttributeList>\n'
            f'{pad}            <Name>{func}</Name>\n'
            f'{pad}            <Type>SystemFunction</Type>\n'
            f'{pad}          </AttributeList>\n'
            f'{pad}          <ObjectList>\n'
            f'{pad}            <Hmi.Event.FunctionListEntryParameter ID="{pid}" CompositionName="Parameters">\n'
            f'{pad}              <AttributeList>\n'
            f'{pad}                <Name>Tag</Name>\n'
            f'{pad}              </AttributeList>\n'
            f'{pad}              <LinkList>\n'
            f'{pad}                <Value TargetID="@OpenLink">\n'
            f'{pad}                  <Name>{esc(tag)}</Name>\n'
            f'{pad}                </Value>\n'
            f'{pad}              </LinkList>\n'
            f'{pad}            </Hmi.Event.FunctionListEntryParameter>\n'
            f'{pad}          </ObjectList>\n'
            f'{pad}        </Hmi.Event.FunctionListEntry>\n'
            f'{pad}      </ObjectList>\n'
            f'{pad}    </Hmi.Event.FunctionListEventHandler>\n'
            f'{pad}  </ObjectList>\n'
            f'{pad}</Hmi.Event.Event>')
    objs.append(font_xml(12, size=font_size, style='Bold'))
    objs.append(mtext_xml('HelpText', '', 12))
    objs.append(mtext_xml('TextOff', text, 12))
    objs.append(mtext_xml('TextOn', text, 12))
    return _item('Button', name, at, objects=objs)


def screen_xml(name, number, items_xml, width=800, height=480,
               back=(24, 28, 40), grid=(24, 28, 40), template='模板_1'):
    htxt = mtext_xml('HelpText', '', 6)
    layer_objs = '\n'.join(items_xml)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<Document>\n'
        '  <Engineering version="V18" />\n'
        '  <DocumentInfo>\n'
        '    <Created>2026-12-26T14:30:00.0000000Z</Created>\n'
        '    <ExportSetting>WithDefaults</ExportSetting>\n'
        '    <InstalledProducts>\n'
        '      <Product>\n'
        '        <DisplayName>Totally Integrated Automation Portal</DisplayName>\n'
        '        <DisplayVersion>V18</DisplayVersion>\n'
        '      </Product>\n'
        '      <OptionPackage>\n'
        '        <DisplayName>TIA Portal Openness</DisplayName>\n'
        '        <DisplayVersion>V18</DisplayVersion>\n'
        '      </OptionPackage>\n'
        '    </InstalledProducts>\n'
        '  </DocumentInfo>\n'
        f'  <Hmi.Screen.Screen ID="0">\n'
        '    <AttributeList>\n'
        f'      <ActiveLayer>0</ActiveLayer>\n'
        f'      <BackColor>{col(back)}</BackColor>\n'
        f'      <GridColor>{col(grid)}</GridColor>\n'
        f'      <Height>{height}</Height>\n'
        f'      <Name>{esc(name)}</Name>\n'
        f'      <Number>{number}</Number>\n'
        '      <Visible>true</Visible>\n'
        f'      <Width>{width}</Width>\n'
        '    </AttributeList>\n'
        '    <LinkList>\n'
        '      <Template TargetID="@OpenLink">\n'
        f'        <Name>{esc(template)}</Name>\n'
        '      </Template>\n'
        '    </LinkList>\n'
        '    <ObjectList>\n'
        + htxt + '\n'
        f'      <Hmi.Screen.ScreenLayer ID="{nid()}" CompositionName="Layers">\n'
        '        <AttributeList>\n'
        '          <Index>0</Index>\n'
        '          <Name />\n'
        '          <VisibleES>true</VisibleES>\n'
        '        </AttributeList>\n'
        '        <ObjectList>\n'
        + layer_objs + '\n'
        '        </ObjectList>\n'
        '      </Hmi.Screen.ScreenLayer>\n'
        '    </ObjectList>\n'
        '  </Hmi.Screen.Screen>\n'
        '</Document>\n')


# ------------------------------------------------------------------ 配色
BG = (24, 28, 40)
PANEL = (36, 43, 58)
PANEL_BORDER = (72, 84, 108)
TITLE_BAR = (20, 62, 112)
ACCENT = (255, 200, 70)
TEXT = (225, 230, 240)
DIM = (150, 162, 182)
LAMP_OFF = (98, 106, 120)
GREEN = (0, 190, 85)
RED = (232, 55, 45)
AMBER = (255, 172, 30)
