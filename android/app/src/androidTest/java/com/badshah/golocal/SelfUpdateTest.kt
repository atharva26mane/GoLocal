package com.badshah.golocal

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The app installs its own file again, the way UpdateJob does it: closed, and nobody there to say yes. Android ends the app
 * for that, and this test with it. So it runs alone, and emulator.sh looks at the result from outside.
 */
@RunWith(AndroidJUnit4::class)
class SelfUpdateTest {
    @Test
    fun installsWithoutAQuestion() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        check(app.packageManager.canRequestPackageInstalls()) { "He has not allowed it" }
        val copy = File(app.cacheDir, "self.apk")
        File(app.applicationInfo.sourceDir).copyTo(copy, overwrite = true)
        Updates.handOver(app, copy)
        Thread.sleep(60_000)
        error("Nothing was installed")
    }
}
