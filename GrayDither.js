ObjC.import('AppKit')

// ---------------------------------------------------------------- constants
var DEFAULT_ALPHA = 3
var MAX_ALPHA = 12
var DEFAULT_GRAIN = 1.0
var TILE = 64
// Above Launchpad, Dock, menu bar and full-screen windows; below the cursor.
var DEFAULT_LEVEL = 2147483629

var LEVELS = [0, 85, 170, 255]
var CELLS = (function () {
    var out = []
    var pairs = [[0, 1], [0, 2], [3, 1], [3, 2]]
    for (var i = 0; i < pairs.length; i++) {
        var a = pairs[i][0], b = pairs[i][1]
        out.push([a, b, 3 - b, 3 - a])
        out.push([b, a, 3 - a, 3 - b])
    }
    return out
})()

var alpha = DEFAULT_ALPHA
var grain = DEFAULT_GRAIN
var enabled = true
var overlayLevel = DEFAULT_LEVEL
var lastPrefAlpha = null
var lastPrefGrain = null

var windows = []          // [{ win: NSWindow, scale: number }]
var statusItem = null
var panel = null
var slider = null
var grainSlider = null
var valueLabel = null
var grainLabel = null
var enableCheck = null
var panelWasVisible = false

// ------------------------------------------------------------------ logging
function log(msg) {
    try {
        var path = ObjC.unwrap($.NSHomeDirectory()) + '/Library/Logs/GrayDither.log'
        var line = new Date().toString() + '  ' + msg + '\n'
        // Overwrite rather than append: the applet sandbox allows
        // writeToFileAtomically: but not always file-handle appends.
        $.NSString.stringWithString(line)
            .writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null)
    } catch (e) {}
}

// ------------------------------------------------------------------- prefs
function prefDouble(key, def) {
    try {
        var d = $.NSUserDefaults.standardUserDefaults
        var v = d.objectForKey(key)
        if (v && !v.isNil()) return d.doubleForKey(key)
    } catch (e) {}
    return def
}

function prefBool(key, def) {
    try {
        var d = $.NSUserDefaults.standardUserDefaults
        var v = d.objectForKey(key)
        if (v && !v.isNil()) return d.boolForKey(key)
    } catch (e) {}
    return def
}

function savePrefs() {
    try {
        var d = $.NSUserDefaults.standardUserDefaults
        d.setDoubleForKey(alpha, 'ditherAlpha')
        d.setDoubleForKey(grain, 'grain')
        d.setBoolForKey(enabled, 'enabled')
        d.synchronize
    } catch (e) {}
}

// ----------------------------------------------------------------- pattern
function rnd() {
    rnd.seed = (rnd.seed * 1664525 + 1013904223) >>> 0
    return rnd.seed / 4294967296
}

function buildPattern(a, scale, g) {
    var rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
        null, TILE, TILE, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0)
    rnd.seed = 123
    for (var cy = 0; cy < TILE; cy += 2) {
        for (var cx = 0; cx < TILE; cx += 2) {
            var cell = CELLS[Math.floor(rnd() * CELLS.length)]
            for (var k = 0; k < 4; k++) {
                var v = LEVELS[cell[k]] / 255
                rep.setColorAtXY(
                    $.NSColor.colorWithCalibratedRedGreenBlueAlpha(v, v, v, a / 255),
                    cx + (k % 2), cy + Math.floor(k / 2))
            }
        }
    }
    var img = $.NSImage.alloc.initWithSize($.NSMakeSize(TILE, TILE))
    img.addRepresentation(rep)
    // One dither cell should land on one device pixel (grain 1.0).
    var pts = TILE / (scale > 0 ? scale : 1) * g
    img.setSize($.NSMakeSize(pts, pts))
    return $.NSColor.colorWithPatternImage(img)
}

// ------------------------------------------------------------------ overlay
function destroyWindows() {
    for (var i = 0; i < windows.length; i++) {
        windows[i].win.orderOut(0)
        windows[i].win.close
    }
    windows = []
}

function makeWindow(screen) {
    var scale = 1
    try { scale = screen.backingScaleFactor } catch (e) {}
    var w = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(
        screen.frame, 0, $.NSBackingStoreBuffered, false)
    w.setOpaque(false)
    w.setBackgroundColor(buildPattern(alpha, scale, grain))
    w.setHasShadow(false)
    w.setIgnoresMouseEvents(true)
    w.setHidesOnDeactivate(false)
    w.setReleasedWhenClosed(false)
    w.setLevel(overlayLevel)
    w.setCollectionBehavior(
        $.NSWindowCollectionBehaviorCanJoinAllSpaces |
        $.NSWindowCollectionBehaviorStationary |
        $.NSWindowCollectionBehaviorIgnoresCycle |
        $.NSWindowCollectionBehaviorFullScreenAuxiliary)
    if (enabled) w.orderFrontRegardless
    return { win: w, scale: scale }
}

function rebuildPatterns() {
    for (var i = 0; i < windows.length; i++) {
        windows[i].win.setBackgroundColor(buildPattern(alpha, windows[i].scale, grain))
    }
}

function syncScreens() {
    var screens = $.NSScreen.screens
    if (windows.length === screens.count) return
    destroyWindows()
    for (var i = 0; i < screens.count; i++) {
        windows.push(makeWindow(screens.objectAtIndex(i)))
    }
}

function applyEnabled() {
    for (var i = 0; i < windows.length; i++) {
        if (enabled) windows[i].win.orderFrontRegardless
        else windows[i].win.orderOut(0)
    }
}

// --------------------------------------------------------------------- UI
function makeLabel(text, rect, size, color, align) {
    var l = $.NSTextField.labelWithString(text)
    l.setFrame(rect)
    l.setFont($.NSFont.systemFontOfSize(size))
    if (color) l.setTextColor(color)
    if (align !== undefined) l.setAlignment(align)
    return l
}

function buildPanel() {
    var style = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable | $.NSWindowStyleMaskUtilityWindow
    panel = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
        $.NSMakeRect(0, 0, 300, 204), style, $.NSBackingStoreBuffered, false)
    panel.setTitle('Gray Dither')
    panel.setLevel($.NSFloatingWindowLevel)
    panel.setHidesOnDeactivate(false)
    panel.setReleasedWhenClosed(false)
    panel.setFloatingPanel(true)
    try { panel.setCollectionBehavior($.NSWindowCollectionBehaviorCanJoinAllSpaces) } catch (e) {}

    var c = panel.contentView
    var secondary = $.NSColor.secondaryLabelColor
    var mono = function () {
        try { return $.NSFont.monospacedDigitSystemFontOfSizeWeight(11, $.NSFontWeightRegular) }
        catch (e) { return $.NSFont.systemFontOfSize(11) }
    }

    c.addSubview(makeLabel('Dither strength', $.NSMakeRect(16, 170, 170, 16), 12, null, 0))
    valueLabel = makeLabel(alpha.toFixed(1), $.NSMakeRect(200, 170, 84, 16), 11, secondary, 2)
    valueLabel.setFont(mono())
    c.addSubview(valueLabel)

    slider = $.NSSlider.alloc.initWithFrame($.NSMakeRect(16, 146, 268, 20))
    slider.setMinValue(0)
    slider.setMaxValue(MAX_ALPHA)
    slider.setDoubleValue(alpha)
    slider.setContinuous(true)
    slider.setToolTip('Noise amplitude. 0 = off, 3 = default, higher masks more banding.')
    c.addSubview(slider)

    c.addSubview(makeLabel('Grain size', $.NSMakeRect(16, 118, 170, 16), 12, null, 0))
    grainLabel = makeLabel(grain.toFixed(2) + 'x', $.NSMakeRect(200, 118, 84, 16), 11, secondary, 2)
    grainLabel.setFont(mono())
    c.addSubview(grainLabel)

    grainSlider = $.NSSlider.alloc.initWithFrame($.NSMakeRect(16, 94, 268, 20))
    grainSlider.setMinValue(0.5)
    grainSlider.setMaxValue(2.0)
    grainSlider.setDoubleValue(grain)
    grainSlider.setContinuous(true)
    grainSlider.setToolTip('Dither cell size. 1.0x = one device pixel.')
    c.addSubview(grainSlider)

    enableCheck = $.NSButton.alloc.initWithFrame($.NSMakeRect(16, 62, 220, 20))
    enableCheck.setButtonType($.NSButtonTypeSwitch)
    enableCheck.setTitle('Enable dithering')
    enableCheck.setState(enabled ? 1 : 0)
    c.addSubview(enableCheck)

    var hint = makeLabel('Covers Launchpad, Dock and menus.',
        $.NSMakeRect(16, 42, 268, 14), 10, secondary, 0)
    c.addSubview(hint)

    var quit = $.NSButton.alloc.initWithFrame($.NSMakeRect(200, 10, 84, 28))
    quit.setTitle('Quit')
    try { quit.setBezelStyle($.NSBezelStyleRounded) } catch (e) {}
    quit.setTarget($.NSApplication.sharedApplication)
    quit.setAction('terminate:')
    quit.setKeyEquivalent('q')
    c.addSubview(quit)

    try { placePanel() } catch (e) {}
}

function buildStatusItem() {
    statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength(-1)
    var b = statusItem.button
    try {
        var img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('circle.lefthalf.filled', 'Gray Dither')
        if (img && !img.isNil()) {
            img.setTemplate(true)
            b.setImage(img)
        } else {
            b.setTitle('◐')
        }
    } catch (e) {
        b.setTitle('◐')
    }
    b.setToolTip('Gray Dither')
    b.setTarget(panel)
    b.setAction('orderFront:')
}

function placePanel() {
    // Top-right corner, just under the menu bar. Deliberately avoids
    // convertRect:toView:/toScreen: bridging, which is fragile in JXA.
    var vf = $.NSScreen.mainScreen.visibleFrame
    var x = vf.origin.x + vf.size.width - 308
    var y = vf.origin.y + vf.size.height - 212
    if (x < vf.origin.x) x = vf.origin.x
    if (y < vf.origin.y) y = vf.origin.y
    panel.setFrameOrigin($.NSMakePoint(x, y))
}

// -------------------------------------------------------------------- entry
function run() {
    try {
        alpha = Math.min(MAX_ALPHA, Math.max(0, prefDouble('ditherAlpha', DEFAULT_ALPHA)))
        grain = Math.min(2.0, Math.max(0.5, prefDouble('grain', DEFAULT_GRAIN)))
        enabled = prefBool('enabled', true)
        overlayLevel = (function () {
            var lv = prefDouble('overlayLevel', 0)
            return lv > 1000 ? lv : DEFAULT_LEVEL
        })()

        buildPanel()
        buildStatusItem()
        syncScreens()
        lastPrefAlpha = alpha
        lastPrefGrain = grain
        log('started alpha=' + alpha + ' grain=' + grain + ' enabled=' + enabled + ' screens=' + windows.length)
    } catch (e) {
        log('startup error: ' + e)
    }
}

function idle() {
    try {
        var changed = false
        var rebuild = false

        // Slider -> state
        var sv = slider.doubleValue
        if (Math.abs(sv - alpha) > 0.001) {
            alpha = sv
            rebuild = true
        }

        var gv = grainSlider.doubleValue
        if (Math.abs(gv - grain) > 0.001) {
            grain = gv
            rebuild = true
        }

        // Checkbox (JXA returns the state as a string)
        var on = Number(enableCheck.state) === 1
        if (on !== enabled) {
            enabled = on
            applyEnabled()
            changed = true
        }

        if (rebuild || changed) {
            if (rebuild) rebuildPatterns()
            savePrefs()
            lastPrefAlpha = alpha
            lastPrefGrain = grain
            changed = true
        }

        // External overrides: defaults write com.thriller.GrayDither ditherAlpha 4
        var pa = prefDouble('ditherAlpha', alpha)
        if (lastPrefAlpha !== null && Math.abs(pa - lastPrefAlpha) > 0.001) {
            alpha = Math.min(MAX_ALPHA, Math.max(0, pa))
            slider.setDoubleValue(alpha)
            rebuildPatterns()
            lastPrefAlpha = alpha
            changed = true
        }
        var pg = prefDouble('grain', grain)
        if (lastPrefGrain !== null && Math.abs(pg - lastPrefGrain) > 0.001) {
            grain = Math.min(2.0, Math.max(0.5, pg))
            grainSlider.setDoubleValue(grain)
            rebuildPatterns()
            lastPrefGrain = grain
            changed = true
        }

        if (changed) {
            valueLabel.setStringValue(alpha.toFixed(1))
            grainLabel.setStringValue(grain.toFixed(2) + 'x')
        }

        syncScreens()
        if (enabled) {
            for (var i = 0; i < windows.length; i++) windows[i].win.orderFrontRegardless
        }

        var vis = panel.isVisible
        if (vis && !panelWasVisible) {
            placePanel()
            try { $.NSApplication.sharedApplication.activateIgnoringOtherApps(true) } catch (e) {}
        }
        panelWasVisible = vis
        return vis ? 120 : 700
    } catch (e) {
        log('idle error: ' + e)
        return 1000
    }
}
