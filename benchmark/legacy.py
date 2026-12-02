"""Read frozen Purho XML using the standard library; no legacy execution or code import."""
import json
import sys
import xml.etree.ElementTree as ET


def name(element):
    return element.tag.rsplit('}', 1)[-1] if isinstance(element.tag, str) else ''


def chunks(group):
    """Ordered literal XML text, with coarse role labels. Never credit unknown or unclassified text."""
    result = []

    def emit(text, role):
        if text and text.strip():
            result.append({'text': text, 'role': role})

    def visit(node, parents, role=None, citation=False):
        tag = name(node)
        if not tag:
            return
        if tag == 'witSpec':
            citation = any(name(e) == 'bibl' for e in node.iter())
        if tag == 'unknown':
            role = 'unknown'
        elif role != 'unknown':
            if tag == 'w':
                role = 'lemma' if 'lem' in parents else 'variant' if 'segVariant' in parents else None
            elif tag == 'wit':
                role = 'citation-author' if citation and 'bibl' not in parents else 'witness'
            elif tag == 'segSiglum':
                role = 'witness-group'
            elif tag == 'citedRange':
                role = 'citation-locator'
            elif tag == 'segOperator':
                role = 'operator'
            elif tag == 'num' and 'lem' in parents:
                role = 'occurrence'
            elif tag == 'c':
                role = 'notation'
            elif tag == 'witDetail':
                role = 'qualification'
            elif tag == 'segNote':
                role = 'note'
        emit(node.text, role)
        for child in node:
            visit(child, parents + [tag], role, citation)
            emit(child.tail, role)

    visit(group, [])
    return result


def extract(path):
    root = ET.parse(path, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))).getroot()
    groups = []
    for node in root.iter():
        if name(node) != 'listApp':
            continue
        for app in node:
            if name(app) != 'app':
                continue
            for group in app:
                if name(group) != 'rdgGrp':
                    continue
                comments = [c.text for c in group if c.tag is ET.Comment]
                groups.append({'id': len(groups) + 1, 'comment': comments[0] if len(comments) == 1 else None,
                               'parentFrom': app.get('from'), 'parentTo': app.get('to'),
                               'unknownElements': sum(name(e) == 'unknown' for e in group.iter()),
                               'chunks': chunks(group), 'pointers': [e.get('target') for e in group.iter() if name(e) == 'ptr' and e.get('target')]})
    total = sum(name(e) == 'rdgGrp' for e in root.iter())
    if total != len(groups):
        raise ValueError(f'Unexpected legacy XML layout: extracted {len(groups)} of {total} groups')
    return groups


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: legacy.py PATH_TO_XML')
    print(json.dumps(extract(sys.argv[1]), ensure_ascii=True))
