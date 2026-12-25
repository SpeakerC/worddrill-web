package com.worddrill.app.util

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.nio.charset.Charset

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class UtilSuiteTest {

    @Test
    fun smartParserAndExampleClientWork() {
        val raw = """{"ok":true,"markdown":"```md\n| 英文 | 词性 | 汉语 |\n|---|---|\n| test | n. | 测试 |\n```"}"""
        val res = SmartParser.parseResponse(raw)
        assertEquals(1, res.count)
        assertTrue(res.markdown.contains("| test | n. | 测试 |"))

        assertEquals("https://a.xyz/api/example", ExampleClient.url("https://a.xyz/api/smart-parse"))
    }

    @Test
    fun updaterAndTtsPackManifestParsing() {
        val json = """{"versionCode":201,"versionName":"2.0.1","url":"https://x.com/a.apk","size":123,"md5":"abc"}"""
        val info = Updater.parseManifest(json)
        assertNotNull(info)
        assertEquals(201, info!!.versionCode)

        val picked = Updater.fetch(listOf("u1", "u2"), 200) { url ->
            if (url == "u1") throw RuntimeException("timeout")
            info
        }
        assertEquals(201, picked?.versionCode)

        val pack = TtsPack.parse(json)
        assertNotNull(pack)
        assertEquals(TtsPack.SheetMode.UNSUPPORTED, TtsPack.modeFor(false, 0, pack))
        assertEquals(TtsPack.SheetMode.NOT_INSTALLED, TtsPack.modeFor(true, 0, pack))
        assertEquals(TtsPack.SheetMode.UPDATE, TtsPack.modeFor(true, 1, pack))
        assertEquals(TtsPack.SheetMode.NO_MANIFEST, TtsPack.modeFor(true, 0, null))
        assertNull(TtsPack.parse("{}"))
    }

    @Test
    fun textFilesDecodesUtf8BomAndGbk() {
        val utf8Bom = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + "你好".toByteArray(Charsets.UTF_8)
        assertEquals("你好", TextFiles.decode(utf8Bom))

        val gbk = "中文词表".toByteArray(Charset.forName("GB18030"))
        assertEquals("中文词表", TextFiles.decode(gbk))
    }

    @Test
    fun aboutConfigParsesFields() {
        val fallback = AboutInfo("单词练习", "2.0", "dev", "sum", emptyList(), "")
        val parsed = AboutConfig.parse("名称 = WordDrill\n版本 = 2.0.0\n信息 = 架构 | Compose", fallback)
        assertEquals("WordDrill", parsed.name)
        assertEquals("2.0.0", parsed.version)
        assertEquals(1, parsed.rows.size)
    }
}
